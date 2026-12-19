import * as Effect from "effect/Effect"
import { type Account, type Address, isAddressEqual } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import type * as Write from "../../Write.ts"
import { clientOf } from "../ensforge/ensforge.ts"
import { addressOf } from "../ensforge/wallet.ts"
import { merge } from "../plan/plan.ts"
import { isPlan } from "../plan/schema.ts"
import { sendPlan } from "./send.ts"
import { resolveSigner } from "./signer.ts"
import { estimatePlan, simulatePlan, type Target } from "./simulate.ts"
import { definitionOf } from "./write.ts"

/**
 * What the pipeline takes: a write, writes to send as one plan, or a plan prepared before.
 *
 * @internal
 */
export type Input = Write.Write.Any | Plan.Plan | ReadonlyArray<Write.Write.Any>

interface Prepared {
  readonly plan: Plan.Plan
  readonly value: unknown
}

const prepared = (
  ens: Ensforge.Ensforge,
  input: Input,
  account: Address | undefined
): Effect.Effect<Prepared, EnsforgeError.EnsforgeError> => {
  if (isPlan(input)) return Effect.succeed({ plan: input, value: undefined })

  const writes: ReadonlyArray<Write.Write.Any> = Array.isArray(input) ? input : [input]

  return Effect.gen(function*() {
    const definitions = writes.map(definitionOf)
    const plans = yield* Effect.forEach(definitions, (definition) => definition.plan({ ens, account }))
    const [first, ...rest] = plans
    if (first === undefined) {
      return yield* new PlanError.PlanError({
        reason: new PlanError.PlanInvalid({ detail: "there are no writes to send" }),
        operation: "Write.send"
      })
    }

    const plan = rest.length === 0 && !Array.isArray(input) ? first : yield* Effect.fromResult(merge([first, ...rest]))
    const values = definitions.map((definition, index) => definition.value(plans[index] ?? first))

    return { plan, value: Array.isArray(input) ? values : values[0] }
  })
}

/**
 * The plan of a write or of writes merged in order.
 *
 * @internal
 */
export const prepare = (
  ens: Ensforge.Ensforge,
  input: Input,
  options: { readonly account?: Account | Address | undefined }
): Effect.Effect<Plan.Plan, EnsforgeError.EnsforgeError> =>
  Effect.map(prepared(ens, input, addressOf(options.account) ?? ens.account), ({ plan }) => plan)

const targetOf = (ens: Ensforge.Ensforge, plan: Plan.Plan, account: Address | undefined) =>
  Effect.map(Effect.fromResult(clientOf(ens, plan.chainId)), (client): Target => ({
    client,
    chainId: plan.chainId,
    account,
    operation: plan.operation
  }))

/**
 * Simulates a write or a plan without sending it.
 *
 * @internal
 */
export const simulate = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  input: Input,
  options: { readonly account?: Account | Address | undefined }
): Effect.fn.Return<Plan.Simulation, EnsforgeError.EnsforgeError> {
  const account = addressOf(options.account) ?? ens.account
  const { plan } = yield* prepared(ens, input, account)

  return yield* simulatePlan(yield* targetOf(ens, plan, account ?? plan.account), plan)
})

/**
 * The gas and value sending a write or a plan takes.
 *
 * @internal
 */
export const estimateGas = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  input: Input,
  options: { readonly account?: Account | Address | undefined }
): Effect.fn.Return<Plan.Estimate, EnsforgeError.EnsforgeError> {
  const account = addressOf(options.account) ?? ens.account
  const { plan } = yield* prepared(ens, input, account)

  return yield* estimatePlan(yield* targetOf(ens, plan, account ?? plan.account), plan)
})

/**
 * How `send` and `resume` send.
 *
 * @internal
 */
export interface SendOptions {
  readonly account?: Account | Address | undefined
  readonly simulate?: boolean | undefined
  readonly confirmations?: number | undefined
  readonly timeout?: number | undefined
  readonly onStep?: ((event: Write.Write.Event) => void) | undefined
}

const sendPrepared = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  { plan, value }: Prepared,
  options: SendOptions,
  resumed?: Plan.Progress
): Effect.fn.Return<Write.Write.Result<unknown>, EnsforgeError.EnsforgeError> {
  const context = { operation: plan.operation, chainId: plan.chainId, planId: plan.id }
  if (plan.calls.length === 0) {
    return yield* new PlanError.PlanError({
      reason: new PlanError.PlanInvalid({ detail: "the plan has no calls" }),
      ...context
    })
  }

  const signer = yield* resolveSigner(ens, plan.chainId, options.account)
  if (plan.account !== undefined && !isAddressEqual(plan.account, signer.address)) {
    return yield* new PlanError.PlanError({
      reason: new PlanError.PlanAccountMismatch({ expected: plan.account, actual: signer.address }),
      ...context
    })
  }

  const target = yield* targetOf(ens, plan, signer.address)
  const sent = yield* sendPlan(ens, target, signer, plan, {
    simulate: options.simulate ?? ens.config.simulate,
    confirmations: options.confirmations ?? 1,
    timeout: options.timeout,
    onStep: options.onStep
  }, resumed)

  return {
    value,
    plan,
    // A plan with calls submits at least one transaction, or fails.
    hash: sent.hashes.at(-1) ?? "0x",
    hashes: sent.hashes,
    receipts: sent.receipts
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
    prepared(ens, input, addressOf(options.account) ?? ens.account),
    (ready) => sendPrepared(ens, ready, options)
  )

/**
 * Continues a plan sent before from its saved progress: confirms the steps it submitted and sends the rest.
 *
 * @internal
 */
export const resume = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  target: { readonly id: string } | Plan.Progress,
  options: SendOptions
): Effect.fn.Return<Write.Write.Result<void>, EnsforgeError.EnsforgeError> {
  const progress = "plan" in target ? target : yield* Effect.tryPromise({
    try: () => ens.config.storage.get(target.id),
    catch: (cause) =>
      new PlanError.PlanError({
        reason: new PlanError.PlanNotFound({ id: target.id, detail: "the plan storage failed", cause }),
        operation: "Write.resume"
      })
  }).pipe(
    Effect.flatMap((saved) =>
      saved === undefined
        ? Effect.fail(
          new PlanError.PlanError({ reason: new PlanError.PlanNotFound({ id: target.id }), operation: "Write.resume" })
        )
        : Effect.succeed(saved)
    )
  )

  const result = yield* sendPrepared(ens, { plan: progress.plan, value: undefined }, options, progress)

  return { ...result, value: undefined }
})
