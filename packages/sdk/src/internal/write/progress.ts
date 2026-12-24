import * as Arr from "effect/Array"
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
import { isKnownTransaction } from "./landed.ts"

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
 * `progress`, or what the storage saved for its plan since: resuming from an old value would send again the steps
 * sent after it was read. A storage that has none, or fails, leaves the value.
 *
 * @internal
 */
export const newestProgress = (ens: Ensforge.Ensforge, progress: Plan.Progress): Effect.Effect<Plan.Progress> =>
  Effect.tryPromise(() => ens.config.storage.get(progress.plan.id)).pipe(
    Effect.orElseSucceed(() => undefined),
    Effect.map((saved) => saved !== undefined && saved.updatedAt > progress.updatedAt ? saved : progress)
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

// How many of a step's calls a transaction ran: one when it is a call of the step itself, else those a batch carries,
// whose target and calldata are inside its own (`multiSend`, `executeBatch`, `handleOps`).
const callsCarried = (
  step: Plan.Step,
  { input, to }: { readonly input: Hex; readonly to: Address | null }
): number => {
  const direct = step.calls.some((call) =>
    to !== null && isAddressEqual(call.to, to) && call.data.toLowerCase() === input.toLowerCase()
  )
  if (direct) return 1

  const carries = (data: string) => input.toLowerCase().includes(data.toLowerCase().slice(2))

  return Math.max(1, step.calls.filter((call) => carries(call.to) && carries(call.data)).length)
}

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
 * The hash joins the ones saved for the step's other calls: it takes the place of the first the chain no longer knows,
 * else it is the next call's, else the last's. A batch stands for every call it carries.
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

  const saved = progress.submitted[step.id] ?? []
  const known = yield* Effect.forEach(saved, (hash) => isKnownTransaction(client, hash, context))
  const vanished = known.indexOf(false)
  const carried = callsCarried(step, transaction)
  const at = vanished === -1 ? Math.min(saved.length, Math.max(0, step.calls.length - carried)) : vanished
  const hashes = saved.includes(options.hash)
    ? saved
    : [...saved.slice(0, at), ...Arr.makeBy(carried, () => options.hash), ...saved.slice(at + carried)]
  // The transaction is the step's outcome now, not the Safe transaction it was waiting for.
  const { [step.id]: _executed, ...safeTransactions } = progress.safeTransactions ?? {}

  const updated: Plan.Progress = {
    ...progress,
    submitted: { ...progress.submitted, [step.id]: hashes },
    ...(progress.safeTransactions === undefined ? {} : { safeTransactions }),
    updatedAt: yield* Clock.currentTimeMillis
  }
  yield* Effect.tryPromise({
    try: () => ens.config.storage.set(updated),
    catch: (cause) => storageFailed(operation, plan.id, cause)
  })

  return updated
})
