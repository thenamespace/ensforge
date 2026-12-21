import type * as Plan from "../../Plan.ts"

/**
 * A plan's steps as simulated blocks: a new block at each step that waits, each timed that long after the block
 * before (or at the wait's `since` plus its seconds), and at least one second after it. `after` is the time the first
 * block follows.
 *
 * @internal
 */
export const waitBlocks = (
  steps: ReadonlyArray<Plan.Step>,
  after: bigint
): Array<{ readonly steps: ReadonlyArray<Plan.Step>; readonly time: bigint }> => {
  const segments: Array<Array<Plan.Step>> = []
  for (const step of steps) {
    const last = segments.at(-1)
    if (last === undefined || step.waitFor !== undefined) segments.push([step])
    else last.push(step)
  }

  const one = BigInt(1)
  let time = after

  return segments.map((segment) => {
    const wait = segment[0]?.waitFor
    const next = wait?.since === undefined ? time + one + (wait?.seconds ?? BigInt(0)) : wait.since + wait.seconds
    time = next > time ? next : time + one

    return { steps: segment, time }
  })
}
