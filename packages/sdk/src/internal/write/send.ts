import * as Arr from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { type Hex, isHash, type TransactionReceipt } from "viem"
import { getTransaction } from "viem/actions"

import * as ChainError from "../../ChainError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import * as WalletError from "../../WalletError.ts"
import type * as Write from "../../Write.ts"
import { forgetLocations } from "../name/location.ts"
import { checkPreconditions } from "../plan/precondition.ts"
import type { Reader } from "../rpc/reader.ts"
import { group } from "./bundle.ts"
import { sendOffchainWrite } from "./erc7884.ts"
import { follow, type Route } from "./route.ts"
import { type Proposal, safeOf } from "./safe.ts"
import type { Signer } from "./signer.ts"
import { simulatableSteps, simulatePlan, simulateStep, type Target } from "./simulate.ts"
import {
  capabilitiesOf,
  executionOf,
  followBundle,
  proposalBlock,
  receiptsOf,
  sendBundle,
  sendSequential,
  type Transport
} from "./transport.ts"
import { waitFor } from "./wait.ts"

/**
 * How a plan is sent.
 *
 * @internal
 */
export interface SendOptions {
  readonly simulate: boolean
  readonly confirmations: number
  readonly timeout?: number | undefined
  /** How long a Safe's owners have to execute each Safe transaction, in milliseconds. */
  readonly safeTimeout: number
  readonly onStep?: ((event: Write.Write.Event) => void) | undefined
  readonly mode: Write.Write.Mode
  readonly maxBundleCalls: number
  readonly paymaster?: Write.Write.Paymaster | undefined
  /** The route that sends the steps (one with `send`), and what it sees of the write. */
  readonly route?:
    | {
      readonly via: Write.Write.Via<unknown>
      readonly context: Write.Write.Via.Context
      readonly send: NonNullable<Route<EnsforgeError.EnsforgeError>["send"]>
    }
    | undefined
}

/**
 * What sending a plan produced.
 *
 * @internal
 */
export interface Sent {
  readonly hashes: ReadonlyArray<Hex>
  readonly receipts: ReadonlyArray<TransactionReceipt>
  /** The last EIP-5792 bundle's id, when steps went as bundles. */
  readonly bundleId: string | undefined
}

/**
 * Sends a plan's steps in order and saves its progress after every submission, so `resume` continues it.
 *
 * **Details**
 *
 * - Every step is simulated before the wallet prompt unless `simulate` is off: the steps before the first wait up
 *   front, each later one right before it is sent.
 * - Steps are sent in the groups `bundle.ts` forms: an EIP-5792 bundle when the wallet sends atomic bundles (`auto`),
 *   when `mode` is `"batch"`, or through a paymaster; otherwise one transaction per call. Only a wallet with atomic
 *   bundles groups several steps, and only a bundle of several calls asks it for atomicity: through a paymaster, a
 *   wallet without atomic bundles gets each step as a bundle of its own, and a step that must land as one batch fails
 *   before the wallet is asked. A route that sends sends each step itself, except `from: "signer"` steps.
 * - Each group waits for the previous one's receipts, so it can depend on them. A step's `waitFor` counts chain time
 *   from the block that confirmed the previous step, or from its `since`.
 * - A step's preconditions are read right before it is sent; one that changed since planning fails `PlanStale`.
 * - Off-chain steps (ERC-7884) are signed and POSTed to the resolver's gateway; they have no transactions.
 * - From a Safe, the wallet answers a send with a `safeTxHash`. The step is reported `awaiting-signatures` and saved
 *   with it, and its transaction is the one that executed it, found in the Safe's logs.
 * - Resuming (`resumed`), a step submitted before is confirmed instead of sent again, unless its transactions
 *   vanished, its bundle failed, or its route reports it failed before landing. A transaction that landed as a
 *   speed-up is saved under its replacement's hash, since the node forgets the original. A Safe transaction is
 *   waited for again, never proposed twice.
 * - Saving progress is best effort: storage that is unavailable must not stop a write.
 * - Afterwards, sent or not, the client forgets where the names the plan touches live.
 *
 * @internal
 */
export const sendPlan = Effect.fnUntraced(
  function*(
    ens: Ensforge.Ensforge,
    target: Target,
    reader: Reader,
    signer: Signer,
    plan: Plan.Plan,
    options: SendOptions,
    resumed?: Plan.Progress
  ): Effect.fn.Return<Sent, EnsforgeError.EnsforgeError> {
    const context = { operation: plan.operation, chainId: plan.chainId, account: signer.address, planId: plan.id }
    const { route } = options
    // A route sends as itself; only the wallet's own account can be a Safe that answers with a `safeTxHash`.
    const safe = route === undefined ? yield* safeOf(reader, signer.address) : undefined
    const transport: Transport = {
      client: target.client,
      signer,
      chainId: plan.chainId,
      context,
      timeout: options.timeout,
      safe: safe === undefined ? undefined : { account: safe, timeout: options.safeTimeout }
    }
    const emit = (event: Omit<Write.Write.Event, "planId">) =>
      Effect.sync(() => options.onStep?.({ planId: plan.id, ...event }))

    // Steps sent through a route are known only to that route; sending them from the wallet would run them twice.
    if (route === undefined && resumed !== undefined && Object.keys(resumed.references).length > 0) {
      return yield* new PlanError.PlanError({ reason: new PlanError.PlanRouteRequired({}), ...context })
    }

    if (options.paymaster !== undefined && (options.mode === "sequential" || route !== undefined)) {
      return yield* new ConfigError.ConfigError({
        reason: new ConfigError.InvalidOption({
          option: "paymaster",
          detail: "a paymaster pays for bundles, which `mode: \"sequential\"` and routes never send"
        }),
        ...context
      })
    }
    const capabilities = route === undefined && options.mode !== "sequential"
      ? yield* capabilitiesOf(transport)
      : { atomic: false, paymaster: false }
    if (options.paymaster !== undefined && !capabilities.paymaster) {
      return yield* new ConfigError.ConfigError({
        reason: new ConfigError.UnsupportedOnDeployment({
          feature: "Paying through a paymaster (ERC-7677)",
          detail: "the wallet does not report `paymasterService` on this chain"
        }),
        ...context
      })
    }
    if (options.mode === "batch" && !capabilities.atomic) {
      return yield* new WalletError.WalletError({ reason: new WalletError.WalletBatchUnsupported({}), ...context })
    }
    const bundled = capabilities.atomic || options.paymaster !== undefined
    const atomic = Arr.findFirst(plan.steps, (step) => step.atomic === true && step.calls.length > 1)
    if (route === undefined && !capabilities.atomic && Option.isSome(atomic)) {
      return yield* new WalletError.WalletError({
        reason: new WalletError.WalletBatchUnsupported({
          detail: `step "${atomic.value.id}" must land as one batch, and the wallet sends no atomic EIP-5792 bundles`
        }),
        ...context
      })
    }
    // A bundle of one call is a bundle only when asked for: otherwise a plain transaction is one prompt too.
    const asBundle = (calls: number) =>
      bundled && (calls > 1 || options.mode === "batch" || options.paymaster !== undefined)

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
    const saveSubmitted = (steps: ReadonlyArray<Plan.Step>, hashes: ReadonlyArray<Hex>) =>
      save({
        submitted: { ...progress.submitted, ...Object.fromEntries(steps.map((step) => [step.id, hashes])) },
        // Hashes are saved once a step's Safe transaction executed: the transaction that executed it replaces it.
        ...(progress.safeTransactions === undefined ? {} : {
          safeTransactions: Object.fromEntries(
            Object.entries(progress.safeTransactions).filter(([id]) => !steps.some((step) => step.id === id))
          )
        })
      })
    // The owners of a Safe sign a proposal before it becomes a transaction: saved so a resume waits for it.
    const proposed = (steps: ReadonlyArray<Plan.Step>, proposal: Proposal) =>
      Effect.andThen(
        save({
          safeTransactions: {
            ...progress.safeTransactions,
            ...Object.fromEntries(steps.map((step) => [step.id, proposal]))
          }
        }),
        Effect.forEach(
          steps,
          (step) =>
            emit({ step, status: "awaiting-signatures", safeTxHash: proposal.safeTxHash, threshold: safe?.threshold }),
          { discard: true }
        )
      )

    // A resumed plan is simulated step by step: its earlier steps already changed the state.
    if (options.simulate && resumed === undefined) {
      const simulation = yield* simulatePlan(target, plan)
      const failed = simulation.steps.find((step) => !step.ok)
      if (failed?.error !== undefined) return yield* Effect.fail(failed.error)
    }
    const simulatedUpFront = resumed === undefined && options.simulate ? simulatableSteps(plan).length : 0
    yield* save({ status: "pending" })

    // What a step submitted before became: its transactions, or `undefined` when it has to be sent again.
    const resumedHashes = Effect.fnUntraced(function*(step: Plan.Step) {
      const proposal = progress.safeTransactions?.[step.id]
      const bundle = progress.bundles[step.id]
      if (proposal !== undefined && bundle === undefined && transport.safe !== undefined) {
        yield* proposed([step], proposal)

        return [...(progress.submitted[step.id] ?? []), yield* executionOf(transport, proposal)]
      }

      const submitted = progress.submitted[step.id]
      if (submitted !== undefined && (submitted.length > 0 || step.offchain !== undefined)) {
        const known = yield* Effect.forEach(
          submitted,
          (hash) =>
            Effect.tryPromise(() => getTransaction(target.client, { hash })).pipe(
              Effect.as(true),
              Effect.orElseSucceed(() => false)
            )
        )

        return known.every(Boolean) ? submitted : undefined
      }

      const reference = progress.references[step.id]
      if (reference !== undefined && route !== undefined) return yield* follow(route.via, route.context, ens, reference)

      return bundle === undefined ? undefined : yield* followBundle(transport, bundle, proposal)
    })
    const recorded = (step: Plan.Step) =>
      progress.submitted[step.id] !== undefined || progress.bundles[step.id] !== undefined
      || progress.references[step.id] !== undefined || progress.safeTransactions?.[step.id] !== undefined

    const hashes: Array<Hex> = []
    const receipts: Array<TransactionReceipt> = []
    let bundleId: string | undefined
    let previous: { readonly steps: ReadonlyArray<Plan.Step>; readonly hashes: ReadonlyArray<Hex> } | undefined
    let current: ReadonlyArray<Plan.Step> = []
    const confirmPrevious = Effect.fnUntraced(function*(confirmations: number) {
      if (previous === undefined || previous.hashes.length === 0) return undefined

      const { steps, hashes: last } = previous
      const confirmed = yield* receiptsOf(transport, last, confirmations)
      receipts.push(...confirmed)
      // A sped-up transaction lands under its replacement's hash, and the node forgets the original: saving the
      // replacement lets a resume find the step landed instead of sending it again.
      const landedAs = new Map(Arr.zip(last, confirmed.map((receipt) => receipt.transactionHash)))
      const relabel = (sent: ReadonlyArray<Hex>) => sent.map((hash) => landedAs.get(hash) ?? hash)
      if (last.some((hash) => landedAs.get(hash) !== hash)) {
        hashes.splice(0, hashes.length, ...relabel(hashes))
        yield* save({
          submitted: {
            ...progress.submitted,
            ...Object.fromEntries(steps.map((step) => [step.id, relabel(progress.submitted[step.id] ?? last)]))
          }
        })
      }
      for (const step of steps) yield* emit({ step, status: "confirmed", hashes: relabel(last) })
      previous = undefined

      return confirmed.at(-1)
    })
    const landed = (steps: ReadonlyArray<Plan.Step>, sent: ReadonlyArray<Hex>) => {
      hashes.push(...sent)
      // Only the last transaction needs a receipt: the ones before it were mined first.
      previous = { steps, hashes: sent.slice(-1) }
    }

    const run = Effect.gen(function*() {
      for (
        const members of group(plan.steps, {
          maxCalls: options.maxBundleCalls,
          bundled: capabilities.atomic,
          alone: recorded
        })
      ) {
        current = members
        const [first] = members
        if (first === undefined) continue

        if (recorded(first)) {
          const before = yield* resumedHashes(first)
          if (before !== undefined) {
            yield* confirmPrevious(1)
            yield* saveSubmitted(members, before)
            // Calls sent one at a time save each hash as it goes: a step that stopped part way sends the rest.
            const sentOneByOne = progress.bundles[first.id] === undefined
              && progress.references[first.id] === undefined && first.offchain === undefined
            const rest = sentOneByOne ? Arr.flatMap(members, (step) => step.calls).slice(before.length) : []
            if (rest.length === 0) {
              landed(members, before)
              continue
            }

            hashes.push(...before)
            receipts.push(...yield* receiptsOf(transport, before.slice(-1), 1))
            if (options.simulate) {
              const error = yield* simulateStep(target, { ...first, calls: rest })
              if (error !== undefined) return yield* Effect.fail(error)
            }
            const sent = yield* sendSequential(
              transport,
              rest,
              undefined,
              (submitted) => saveSubmitted(members, [...before, ...submitted]),
              (proposal) => proposed(members, proposal)
            )
            receipts.push(...sent.receipts)
            for (const step of members) yield* emit({ step, status: "submitted", hashes: [...before, ...sent.hashes] })
            landed(members, sent.hashes)
            continue
          }
        }

        const confirmed = yield* confirmPrevious(1)
        if (first.waitFor !== undefined) {
          yield* emit({ step: first, status: "waiting" })
          yield* waitFor(target.client, first.waitFor, confirmed?.blockNumber, context)
        }

        yield* checkPreconditions(reader, members, context)
        const calls = Arr.flatMap(members, (step) => step.calls)
        if (options.simulate && plan.steps.indexOf(first) >= simulatedUpFront && calls.length > 0) {
          const error = yield* simulateStep(target, { ...first, calls })
          if (error !== undefined) return yield* Effect.fail(error)
        }

        if (first.offchain !== undefined) {
          yield* sendOffchainWrite(reader, signer, first, first.offchain)
          yield* saveSubmitted(members, [])
          yield* emit({ step: first, status: "submitted", hashes: [] })
          yield* emit({ step: first, status: "confirmed", hashes: [] })
          continue
        }

        if (route !== undefined && first.from !== "signer") {
          const reference = yield* route.send(first, route.context, ens)
          yield* save({ references: { ...progress.references, [first.id]: reference } })
          yield* emit({ step: first, status: "submitted", reference })
          const routed = yield* follow(route.via, route.context, ens, reference)
          if (routed === undefined) {
            return yield* new PlanError.PlanError({
              reason: new PlanError.RouteFailed({ via: route.via.id, detail: "the step failed before it landed" }),
              ...context,
              step: first.id
            })
          }

          yield* saveSubmitted(members, routed)
          landed(members, routed)
          continue
        }

        if (asBundle(calls.length)) {
          const fromBlock = yield* proposalBlock(transport)
          const id = yield* sendBundle(transport, calls, {
            atomic: capabilities.atomic && calls.length > 1,
            paymaster: options.paymaster
          })
          bundleId = id
          yield* save({ bundles: { ...progress.bundles, ...Object.fromEntries(members.map((step) => [step.id, id])) } })
          // A Safe's wallet answers `wallet_sendCalls` with the `safeTxHash` of one Safe transaction for the bundle.
          const proposal = fromBlock !== undefined && isHash(id) ? { safeTxHash: id, fromBlock } : undefined
          if (proposal !== undefined) yield* proposed(members, proposal)
          const bundle = yield* followBundle(transport, id, proposal)
          if (bundle === undefined) {
            return yield* new ChainError.ChainError({
              reason: new ChainError.ContractReverted({ detail: `bundle ${id} failed before any transaction landed` }),
              ...context,
              step: first.id
            })
          }

          yield* saveSubmitted(members, bundle)
          for (const step of members) yield* emit({ step, status: "submitted", hashes: bundle, bundleId: id })
          landed(members, bundle)
          continue
        }

        const sent = yield* sendSequential(
          transport,
          calls,
          members.length === 1 ? first.gas : undefined,
          (submitted) => saveSubmitted(members, submitted),
          (proposal) => proposed(members, proposal)
        )
        receipts.push(...sent.receipts)
        for (const step of members) yield* emit({ step, status: "submitted", hashes: sent.hashes })
        landed(members, sent.hashes)
      }

      if (options.confirmations > 0) yield* confirmPrevious(options.confirmations)
    })

    yield* run.pipe(
      Effect.tapError((error) =>
        Effect.andThen(
          Effect.forEach(current, (step) => emit({ step, status: "failed", error }), { discard: true }),
          save({ status: "failed", error: error.shortMessage })
        )
      )
    )
    yield* save({ status: "completed", error: undefined })

    return { hashes, receipts, bundleId }
  },
  // A write may move a name (a new resolver, owner or registry): later reads locate it again.
  (effect, ens, _target, _reader, _signer, plan) => Effect.ensuring(effect, forgetLocations(ens, plan.touches?.names))
)
