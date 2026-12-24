import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Account, type Address, isAddressEqual } from "viem"
import { waitForTransactionReceipt } from "viem/actions"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import type * as Write from "../../Write.ts"
import { clientOf } from "../ensforge/ensforge.ts"
import { addressOf } from "../ensforge/wallet.ts"
import { fromViem } from "../errors/fromViem.ts"
import { latestClient } from "../plan/latestClient.ts"
import { make as makeReader, on } from "../rpc/reader.ts"
import { explain } from "./explain.ts"
import { getProgress, newestProgress } from "./progress.ts"
import { context as routeContext, routeOf } from "./route.ts"
import { sendPlan } from "./send.ts"
import { resolveSigner } from "./signer.ts"
import { estimatePlan, simulatePlan, type Target } from "./simulate.ts"
import { type Input, planInput, type Prepared } from "./tuple.ts"

/**
 * The options every pipeline function takes.
 *
 * @internal
 */
export interface PlanOptions {
  readonly account?: Account | Address | undefined
  readonly via?: Write.Write.Via<unknown> | undefined
}

/**
 * How `send` and `resume` send.
 *
 * @internal
 */
export interface SendOptions extends PlanOptions {
  readonly simulate?: boolean | undefined
  readonly confirmations?: number | undefined
  readonly timeout?: number | undefined
  readonly safeTimeout?: number | undefined
  readonly onStep?: ((event: Write.Write.Event) => void) | undefined
  readonly mode?: Write.Write.Mode | undefined
  readonly maxBundleCalls?: number | undefined
  readonly paymaster?: Write.Write.Paymaster | undefined
}

const signerOf = (ens: Ensforge.Ensforge, options: PlanOptions) => options.account ?? ens.account

const targetOf = (ens: Ensforge.Ensforge, plan: Plan.Plan, account: Address | undefined) =>
  Effect.fromResult(
    Result.all({
      client: clientOf(ens, plan.chainId),
      reader: Result.flatMap(makeReader(ens, {}, { operation: plan.operation, account }), (reader) =>
        on(reader, plan.chainId))
    })
  ).pipe(
    Effect.map(({ client, reader }) => ({
      reader,
      target: { client, chainId: plan.chainId, account, operation: plan.operation } satisfies Target
    }))
  )

/**
 * The plan of a write or of writes merged in order, as the route (`via`) rewrites it.
 *
 * @internal
 */
export const prepare = (
  ens: Ensforge.Ensforge,
  input: Input,
  options: PlanOptions
): Effect.Effect<Plan.Plan, EnsforgeError.EnsforgeError> =>
  Effect.map(planInput(ens, input, signerOf(ens, options), options.via), ({ plan }) => plan)

/**
 * Simulates a write or a plan without sending it. A failing step's error is explained as a send's would be.
 *
 * @internal
 */
export const simulate = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  input: Input,
  options: PlanOptions
): Effect.fn.Return<Plan.Simulation, EnsforgeError.EnsforgeError> {
  const signer = signerOf(ens, options)
  const account = addressOf(signer)
  const { explanation, plan } = yield* planInput(ens, input, signer, options.via)
  const { reader, target } = yield* targetOf(ens, plan, account ?? plan.account)
  const simulation = yield* simulatePlan(target, plan)
  const steps = yield* Effect.forEach(simulation.steps, (step) =>
    step.error === undefined
      ? Effect.succeed(step)
      : Effect.map(explain(step.error, plan, reader, explanation), (error) => ({ ...step, error })))

  return { ...simulation, steps }
})

/**
 * The gas and value sending a write or a plan takes.
 *
 * @internal
 */
export const estimateGas = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  input: Input,
  options: PlanOptions
): Effect.fn.Return<Plan.Estimate, EnsforgeError.EnsforgeError> {
  const signer = signerOf(ens, options)
  const account = addressOf(signer)
  const { explanation, plan } = yield* planInput(ens, input, signer, options.via)
  const { reader, target } = yield* targetOf(ens, plan, account ?? plan.account)

  return yield* estimatePlan(target, plan).pipe(
    Effect.catch((error) => Effect.flatMap(explain(error, plan, reader, explanation), Effect.fail))
  )
})

const sendPrepared = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  { confirm, explanation, plan, value }: Prepared,
  options: SendOptions,
  resumed?: Plan.Progress
): Effect.fn.Return<Write.Write.Result<unknown>, EnsforgeError.EnsforgeError> {
  const context = { operation: plan.operation, chainId: plan.chainId, planId: plan.id }
  if (plan.calls.length === 0 && plan.steps.every((step) => step.offchain === undefined)) {
    return yield* new PlanError.PlanError({
      reason: new PlanError.PlanInvalid({ detail: "the plan has nothing to send" }),
      ...context
    })
  }

  // Steps a route sent are known only to that route; its plan's account may be the route's too.
  if (resumed !== undefined && options.via === undefined && Object.keys(resumed.references).length > 0) {
    return yield* new PlanError.PlanError({ reason: new PlanError.PlanRouteRequired({}), ...context })
  }

  const signer = yield* resolveSigner(ens, plan.chainId, options.account)
  const latest = latestClient(ens)
  // A route that acts as another account (`sender`, such as the signer's HCA) prepares plans for that account.
  const sender = options.via === undefined ? undefined : routeOf(options.via).sender
  const routedAs = plan.account === undefined || sender === undefined || isAddressEqual(plan.account, signer.address)
    ? undefined
    : yield* Effect.flatMap(
      routeContext(latest, plan.chainId, signer.account),
      (viaContext) => sender(viaContext, latest)
    )
  if (
    plan.account !== undefined && !isAddressEqual(plan.account, signer.address) &&
    (routedAs === undefined || !isAddressEqual(plan.account, routedAs))
  ) {
    return yield* new PlanError.PlanError({
      reason: new PlanError.PlanAccountMismatch({ expected: plan.account, actual: signer.address }),
      ...context
    })
  }

  const { reader, target } = yield* targetOf(ens, plan, signer.address)
  const send = options.via === undefined ? undefined : routeOf(options.via).send
  const route = options.via === undefined || send === undefined ? undefined : {
    via: options.via,
    context: yield* routeContext(latest, plan.chainId, signer.account),
    ens: latest,
    send
  }
  const sent = yield* sendPlan(ens, target, reader, signer, plan, {
    simulate: options.simulate ?? ens.config.simulate,
    confirmations: options.confirmations ?? 1,
    timeout: options.timeout,
    // Owners of a multisig sign when they can: a day, and `Write.resume` waits again after that.
    safeTimeout: options.safeTimeout ?? 86_400_000,
    onStep: options.onStep,
    mode: options.mode ?? "auto",
    // MetaMask's limit; other wallets take more, which `maxBundleCalls` allows.
    maxBundleCalls: options.maxBundleCalls ?? 10,
    paymaster: options.paymaster,
    route
  }, resumed).pipe(
    Effect.catch((error) => Effect.flatMap(explain(error, plan, reader, explanation), Effect.fail))
  )

  // Only the last transaction of each group was waited for; a value read from receipts needs every one.
  const confirmed = confirm === undefined ? value : yield* Effect.flatMap(
    Effect.forEach(sent.hashes, (hash) => {
      const known = sent.receipts.find((receipt) => receipt.transactionHash === hash)

      return known === undefined
        ? Effect.tryPromise({
          try: (signal) => waitForTransactionReceipt(target.client, { hash, signal }),
          catch: (cause) => fromViem(cause, { ...context, functionName: "eth_getTransactionReceipt" })
        })
        : Effect.succeed(known)
    }),
    (receipts) => confirm({ receipts, reader })
  )

  return {
    value: confirmed,
    plan,
    // An off-chain step has no transaction; a plan of only those has no hash.
    hash: sent.hashes.at(-1) ?? "0x",
    // Steps of one bundle share its transactions.
    hashes: Arr.dedupe(sent.hashes),
    receipts: sent.receipts,
    bundleId: sent.bundleId
  }
})

/**
 * Prepares, simulates and sends a write, writes merged in order, or a plan.
 *
 * @internal
 */
export const send = (
  ens: Ensforge.Ensforge,
  input: Input,
  options: SendOptions
): Effect.Effect<Write.Write.Result<unknown>, EnsforgeError.EnsforgeError> =>
  Effect.flatMap(
    planInput(ens, input, signerOf(ens, options), options.via),
    (prepared) => sendPrepared(ens, prepared, options)
  )

/**
 * Continues a plan sent before from its saved progress: confirms the steps it submitted and sends the rest. Steps a
 * route sent need the same route (`via`), or it fails with `PlanRouteRequired`.
 *
 * @internal
 */
export const resume = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  target: { readonly id: string } | Plan.Progress,
  options: SendOptions
): Effect.fn.Return<Write.Write.Result<void>, EnsforgeError.EnsforgeError> {
  const progress = "plan" in target
    ? yield* newestProgress(ens, target)
    : yield* getProgress(ens, target.id, "Write.resume")
  const result = yield* sendPrepared(
    ens,
    { plan: progress.plan, value: undefined, explanation: { explainers: [], contractKind: undefined } },
    options,
    progress
  )

  return { ...result, value: undefined }
})
