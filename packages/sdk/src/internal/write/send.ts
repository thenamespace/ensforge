import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type { Hex, TransactionReceipt } from "viem"
import { estimateGas, getBlock, getTransaction, sendTransaction, waitForTransactionReceipt } from "viem/actions"

import * as ChainError from "../../ChainError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import type * as Write from "../../Write.ts"
import { fromViem } from "../errors/fromViem.ts"
import type { Signer } from "./signer.ts"
import { simulatableSteps, simulatePlan, simulateStep, type Target, withHeadroom } from "./simulate.ts"

/**
 * How a plan is sent.
 *
 * @internal
 */
export interface SendOptions {
  readonly simulate: boolean
  readonly confirmations: number
  readonly timeout?: number | undefined
  readonly onStep?: ((event: Write.Write.Event) => void) | undefined
}

/**
 * What sending a plan produced.
 *
 * @internal
 */
export interface Sent {
  readonly hashes: ReadonlyArray<Hex>
  readonly receipts: ReadonlyArray<TransactionReceipt>
}

/**
 * Sends a plan's steps in order and saves its progress after every submission, so `resume` continues it.
 *
 * **Details**
 *
 * - Every step is simulated before the wallet prompt unless `simulate` is off: the steps before the first wait up
 *   front, each later one right before it is sent.
 * - Each step waits for the previous one's receipts, so it can depend on them. A step's `waitFor` counts chain time
 *   from the block that confirmed the previous step, or from its `since`.
 * - Resuming (`resumed`), a step already submitted is confirmed instead of sent again, unless its transactions
 *   vanished from the chain.
 * - Saving progress is best effort: storage that is unavailable must not stop a write.
 *
 * @internal
 */
export const sendPlan = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  target: Target,
  signer: Signer,
  plan: Plan.Plan,
  options: SendOptions,
  resumed?: Plan.Progress
): Effect.fn.Return<Sent, EnsforgeError.EnsforgeError> {
  const context = { operation: plan.operation, chainId: plan.chainId, account: signer.address, planId: plan.id }
  const emit = (event: Omit<Write.Write.Event, "planId">) =>
    Effect.sync(() => options.onStep?.({ planId: plan.id, ...event }))
  const tryRpc = <A>(f: () => Promise<A>, extra?: Partial<EnsforgeError.Context>) =>
    Effect.tryPromise({ try: f, catch: (error) => fromViem(error, { ...context, ...extra }) })
  const receiptsOf = Effect.fnUntraced(function*(hashes: ReadonlyArray<Hex>) {
    const receipts: Array<TransactionReceipt> = []
    for (const hash of hashes) {
      const receipt = yield* tryRpc(() =>
        waitForTransactionReceipt(target.client, {
          hash,
          confirmations: Math.max(1, options.confirmations),
          ...(options.timeout === undefined ? {} : { timeout: options.timeout })
        })
      )
      if (receipt.status === "reverted") {
        return yield* new ChainError.ChainError({ reason: new ChainError.TransactionReverted({ hash }), ...context })
      }
      receipts.push(receipt)
    }

    return receipts
  })
  // Chain time can run ahead of wall time (devnets, forks), so check again every polling interval instead of
  // sleeping the whole difference.
  const waitForChainTime = Effect.fnUntraced(function*(timestamp: bigint) {
    for (;;) {
      const block = yield* tryRpc(() => getBlock(target.client, { blockTag: "latest" }))
      if (block.timestamp >= timestamp) return

      const remaining = Duration.seconds(Math.max(1, Number(timestamp - block.timestamp)))
      yield* Effect.sleep(Duration.min(remaining, Duration.millis(target.client.pollingInterval)))
    }
  })

  // Steps sent through a route are known only to that route; sending them from the wallet would run them twice.
  if (resumed !== undefined && Object.keys({ ...resumed.references, ...resumed.bundles }).length > 0) {
    return yield* new PlanError.PlanError({ reason: new PlanError.PlanRouteRequired({}), ...context })
  }

  let progress: Plan.Progress = resumed ?? {
    plan,
    status: "pending",
    submitted: {},
    bundles: {},
    references: {},
    updatedAt: yield* Clock.currentTimeMillis
  }
  const save = (update: Partial<Plan.Progress>) =>
    Effect.flatMap(Clock.currentTimeMillis, (updatedAt) => {
      progress = { ...progress, ...update, updatedAt }
      const saved = progress

      return Effect.ignore(Effect.tryPromise(() => ens.config.storage.set(saved)))
    })

  // A resumed plan is simulated step by step: its earlier steps already changed the state.
  if (options.simulate && resumed === undefined) {
    const simulation = yield* simulatePlan(target, plan)
    const failed = simulation.steps.find((step) => !step.ok)
    if (failed?.error !== undefined) return yield* Effect.fail(failed.error)
  }
  const simulatedUpFront = resumed === undefined && options.simulate ? simulatableSteps(plan).length : 0
  yield* save({ status: "pending" })

  const hashes: Array<Hex> = []
  const receipts: Array<TransactionReceipt> = []
  let previous: { readonly step: Plan.Step; readonly hashes: ReadonlyArray<Hex> } | undefined
  let index = 0
  const confirmPrevious = Effect.gen(function*() {
    if (previous === undefined || previous.hashes.length === 0) return undefined

    const confirmed = yield* receiptsOf(previous.hashes)
    receipts.push(...confirmed)
    yield* emit({ step: previous.step, status: "confirmed", hashes: previous.hashes })

    return confirmed.at(-1)
  })

  const run = Effect.gen(function*() {
    for (; index < plan.steps.length; index++) {
      const step = plan.steps[index]
      if (step === undefined) break

      // Resuming: a step submitted before is confirmed, unless its transactions vanished.
      const recorded = progress.submitted[step.id]
      if (recorded !== undefined && recorded.length > 0) {
        const known = yield* Effect.forEach(
          recorded,
          (hash) =>
            tryRpc(() => getTransaction(target.client, { hash })).pipe(
              Effect.as(true),
              Effect.orElseSucceed(() => false)
            )
        )
        if (known.every(Boolean)) {
          yield* confirmPrevious
          hashes.push(...recorded)
          previous = { step, hashes: recorded }
          continue
        }
      }

      const confirmed = yield* confirmPrevious
      previous = undefined
      if (step.waitFor !== undefined) {
        yield* emit({ step, status: "waiting" })
        const since = step.waitFor.since ?? (confirmed === undefined
          ? undefined
          : (yield* tryRpc(() => getBlock(target.client, { blockNumber: confirmed.blockNumber }))).timestamp)
        if (since !== undefined) yield* waitForChainTime(since + step.waitFor.seconds)
      }

      if (options.simulate && index >= simulatedUpFront) {
        const error = yield* simulateStep(target, step)
        if (error !== undefined) return yield* Effect.fail(error)
      }

      // One transaction per call, each after the previous one's receipt: a call may depend on the one before (a
      // payment after its approval), and wallets estimate gas against mined state.
      const sent: Array<Hex> = []
      for (const { to, data, value } of step.calls) {
        const last = sent.at(-1)
        if (last !== undefined) receipts.push(...(yield* receiptsOf([last])))

        const gas = step.gas ?? withHeadroom(
          yield* tryRpc(() => estimateGas(target.client, { account: signer.address, to, data, value }), {
            contract: to
          })
        )
        sent.push(
          yield* tryRpc(
            () =>
              sendTransaction(signer.wallet, {
                account: signer.account,
                chain: signer.wallet.chain ?? null,
                to,
                data,
                value,
                gas
              }),
            { contract: to }
          )
        )
        yield* save({ submitted: { ...progress.submitted, [step.id]: [...sent] } })
      }

      yield* emit({ step, status: "submitted", hashes: sent })
      hashes.push(...sent)
      previous = { step, hashes: sent.slice(-1) }
    }

    if (options.confirmations > 0) yield* confirmPrevious
  })

  yield* run.pipe(
    Effect.tapError((error) => {
      const step = plan.steps[index]

      return Effect.andThen(
        step === undefined ? Effect.void : emit({ step, status: "failed", error }),
        save({ status: "failed", error: error.shortMessage })
      )
    })
  )
  yield* save({ status: "completed", error: undefined })

  return { hashes, receipts }
})
