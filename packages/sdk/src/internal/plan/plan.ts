import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { isAddressEqual } from "viem"

import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"

/**
 * A plan with a fresh id, its calls flattened from its steps.
 *
 * @internal
 */
export const make = (options: {
  readonly operation: string
  readonly chainId: number
  readonly account?: Plan.Plan["account"]
  readonly steps: ReadonlyArray<Plan.Step>
  readonly requirements?: ReadonlyArray<Plan.Requirement> | undefined
  readonly warnings?: ReadonlyArray<Plan.Warning> | undefined
  readonly deploys?: ReadonlyArray<Plan.Deployment> | undefined
  readonly touches?: Plan.Touches | undefined
}): Plan.Plan => ({
  id: globalThis.crypto.randomUUID(),
  operation: options.operation,
  chainId: options.chainId,
  account: options.account,
  steps: options.steps,
  calls: Arr.flatMap(options.steps, (step) => step.calls),
  requirements: options.requirements ?? [],
  warnings: options.warnings ?? [],
  deploys: options.deploys ?? [],
  ...(options.touches === undefined ? {} : { touches: options.touches })
})

/**
 * One plan that runs `plans` in order, or the mismatch that stops them sharing one.
 *
 * @internal
 */
export const merge = (
  plans: readonly [Plan.Plan, ...ReadonlyArray<Plan.Plan>]
): Result.Result<Plan.Plan, PlanError.PlanError> => {
  const [first] = plans
  const fail = (reason: PlanError.Reason) =>
    Result.fail(new PlanError.PlanError({ reason, operation: "Plan.merge", planId: first.id }))

  const otherChain = plans.find((plan) => plan.chainId !== first.chainId)
  if (otherChain !== undefined) {
    return fail(
      new PlanError.PlanChainMismatch({ expectedChainId: first.chainId, actualChainId: otherChain.chainId })
    )
  }

  // Plans without an account are sent by whoever sends the merged plan; mixing them with one that has an account
  // would send the others from it too.
  const otherAccount = plans.find((plan) =>
    plan.account === undefined || first.account === undefined
      ? plan.account !== first.account
      : !isAddressEqual(plan.account, first.account)
  )
  if (otherAccount !== undefined) {
    return fail(new PlanError.PlanAccountMismatch({ expected: first.account, actual: otherAccount.account }))
  }

  // A step's precondition is what it changes, as read when it was planned. Two plans with the same one were each made
  // without the other, and the later would undo the earlier: two subnames that each attach a registry to their parent.
  const changes = Arr.map(plans, (plan) => Arr.flatMap(plan.steps, (step) => step.preconditions ?? []))
  const conflict = Arr.findFirst(
    Arr.flatMap(
      changes,
      (later, index) =>
        Arr.filter(
          later,
          (precondition) =>
            Arr.some(Arr.flatten(Arr.take(changes, index)), (earlier) =>
              isAddressEqual(earlier.to, precondition.to) && earlier.data === precondition.data)
        )
    ),
    () => true
  )
  if (Option.isSome(conflict)) {
    return fail(
      new PlanError.PlanStale({
        detail:
          `two of the plans change the same state, so the later would undo the earlier (it reads ${conflict.value.to}); `
          + "prepare the writes together as one array, or send them one after the other"
      })
    )
  }

  return Result.succeed(make({
    operation: plans.map((plan) => plan.operation).join("+"),
    chainId: first.chainId,
    account: first.account,
    // Step ids stay unique across the merged plans, and say which plan each came from.
    steps: Arr.flatMap(plans, (plan, index) => Arr.map(plan.steps, (step) => ({ ...step, id: `${index}.${step.id}` }))),
    requirements: Arr.flatMap(plans, (plan) => plan.requirements),
    warnings: Arr.flatMap(plans, (plan) => plan.warnings),
    deploys: Arr.dedupeWith(
      Arr.flatMap(plans, (plan) => plan.deploys),
      (a, b) => a.contract === b.contract && isAddressEqual(a.address, b.address)
    ),
    touches: plans.some((plan) => plan.touches !== undefined)
      ? {
        names: Arr.dedupe(Arr.flatMap(plans, (plan) => plan.touches?.names ?? [])),
        addresses: Arr.dedupeWith(Arr.flatMap(plans, (plan) => plan.touches?.addresses ?? []), isAddressEqual)
      }
      : undefined
  }))
}
