import type * as Plan from "../../Plan.ts"

/**
 * Groups a plan's steps into what is sent together, in order. Without `bundled` every step is sent alone. With it,
 * consecutive steps share a group, an EIP-5792 bundle, while the group stays within `maxCalls` calls. A step with a
 * `waitFor` starts a new group, since the wait counts from the confirmation of the steps before it. Off-chain steps,
 * and steps `alone` names (already submitted, resuming), are groups of their own. A single step with more than
 * `maxCalls` calls is a group of its own too: its calls are never split.
 *
 * @internal
 */
export const group = (
  steps: ReadonlyArray<Plan.Step>,
  options: {
    readonly maxCalls: number
    readonly bundled: boolean
    readonly alone?: ((step: Plan.Step) => boolean) | undefined
  }
): ReadonlyArray<ReadonlyArray<Plan.Step>> => {
  const groups: Array<Array<Plan.Step>> = []
  let calls = 0
  let open = false

  for (const step of steps) {
    const separate = !options.bundled || step.offchain !== undefined || options.alone?.(step) === true
    const last = groups.at(-1)
    if (
      open && last !== undefined && !separate && step.waitFor === undefined &&
      calls + step.calls.length <= options.maxCalls
    ) {
      last.push(step)
      calls += step.calls.length
      continue
    }

    groups.push([step])
    calls = step.calls.length
    open = !separate
  }

  return groups
}
