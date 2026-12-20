import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { type Address, type Hex, isAddressEqual, isHash } from "viem"
import { getTransaction } from "viem/actions"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import { clientOf } from "../ensforge/ensforge.ts"
import { findCause, isNamed } from "../errors/foreign.ts"
import { fromViem } from "../errors/fromViem.ts"

const storageFailed = (operation: string, id: string | undefined, cause: unknown) =>
  new PlanError.PlanError({
    reason: new PlanError.PlanNotFound({ id: id ?? "", detail: "the plan storage failed", cause }),
    operation
  })

/**
 * The saved progress of plan `id`, or `PlanNotFound`.
 *
 * @internal
 */
export const getProgress = (
  ens: Ensforge.Ensforge,
  id: string,
  operation: string
): Effect.Effect<Plan.Progress, PlanError.PlanError> =>
  Effect.tryPromise({
    try: () => ens.config.storage.get(id),
    catch: (cause) => storageFailed(operation, id, cause)
  }).pipe(
    Effect.flatMap((saved) =>
      saved === undefined
        ? Effect.fail(new PlanError.PlanError({ reason: new PlanError.PlanNotFound({ id }), operation }))
        : Effect.succeed(saved)
    )
  )

/**
 * Every saved progress, newest first, of `account`'s plans and in `status` when given.
 *
 * @internal
 */
export const listProgress = (
  ens: Ensforge.Ensforge,
  options: { readonly account?: Address | undefined; readonly status?: Plan.Progress["status"] | undefined }
): Effect.Effect<ReadonlyArray<Plan.Progress>, PlanError.PlanError> =>
  Effect.tryPromise({
    try: () => ens.config.storage.list(),
    catch: (cause) => storageFailed("Write.listProgress", undefined, cause)
  }).pipe(
    Effect.map((saved) =>
      saved
        .filter(({ plan, status }) =>
          (options.status === undefined || status === options.status)
          && (options.account === undefined ||
            (plan.account !== undefined && isAddressEqual(plan.account, options.account)))
        )
        .sort((a, b) => b.updatedAt - a.updatedAt)
    )
  )

/**
 * Records `hash` as step `step`'s transaction in plan `id`'s progress, for a transaction sent outside ensforge (a
 * wallet that lost the response), so `resume` confirms it instead of sending the step again.
 *
 * **Details**
 *
 * The hash must be 32 bytes, the step must be the plan's, and the transaction must exist on the plan's chain and
 * either come from the plan's account or call one of the step's contracts (a smart account or a bundle sends from
 * elsewhere). Otherwise it fails with `InvalidArgument`.
 *
 * @internal
 */
export const reconcile = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  options: { readonly id: string; readonly step: string; readonly hash: Hex }
): Effect.fn.Return<Plan.Progress, EnsforgeError.EnsforgeError> {
  const operation = "Write.reconcile"
  const invalid = (argument: string, input: unknown, detail: string) =>
    new InputError.InputError({ reason: new InputError.InvalidArgument({ argument, input, detail }), operation })
  if (!isHash(options.hash)) return yield* invalid("hash", options.hash, "a transaction hash is 32 bytes")

  const progress = yield* getProgress(ens, options.id, operation)
  const { plan } = progress
  const step = plan.steps.find((candidate) => candidate.id === options.step)
  if (step === undefined) return yield* invalid("step", options.step, `the plan has no step ${options.step}`)

  const context = { operation, chainId: plan.chainId, planId: plan.id, step: step.id }
  const client = yield* Effect.fromResult(clientOf(ens, plan.chainId))
  const transaction = yield* Effect.tryPromise({
    try: () => getTransaction(client, { hash: options.hash }),
    catch: (error): EnsforgeError.EnsforgeError =>
      findCause(error, (cause) => isNamed(cause, ["TransactionNotFoundError"])) === undefined
        ? fromViem(error, context)
        : invalid("hash", options.hash, `chain ${plan.chainId} has no such transaction`)
  })
  const plausible = (plan.account !== undefined && isAddressEqual(plan.account, transaction.from))
    || step.calls.some((call) => transaction.to !== null && isAddressEqual(call.to, transaction.to))
  if (!plausible) {
    return yield* invalid(
      "hash",
      options.hash,
      "the transaction is not from the plan's account or to the step's contracts"
    )
  }

  const updated: Plan.Progress = {
    ...progress,
    submitted: { ...progress.submitted, [step.id]: [options.hash] },
    updatedAt: yield* Clock.currentTimeMillis
  }
  yield* Effect.tryPromise({
    try: () => ens.config.storage.set(updated),
    catch: (cause) => storageFailed(operation, plan.id, cause)
  })

  return updated
})
