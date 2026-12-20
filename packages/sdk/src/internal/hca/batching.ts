import type * as Plan from "../../Plan.ts"

// The route's limits match the ENS app's, so an execution stays well inside a block's gas.

/** @internal */
export const maxCallsPerExecution = 32

/** @internal */
export const maxGasPerExecution = BigInt(15_000_000)

/**
 * Gas `executeByOwner` adds around its calls.
 *
 * @internal
 */
export const executionOverhead = BigInt(100_000)

/**
 * Gas a call counts when its step has no estimate.
 *
 * @internal
 */
export const gasPerCallUnestimated = BigInt(200_000)

/**
 * What the route sends in order: steps the HCA runs as one execution, or one step the signer sends itself.
 *
 * @internal
 */
export type Execution =
  | { readonly kind: "hca"; readonly steps: ReadonlyArray<Plan.Step>; readonly gas: bigint }
  | { readonly kind: "signer"; readonly step: Plan.Step }

const gasOf = (step: Plan.Step): bigint => step.gas ?? BigInt(step.calls.length) * gasPerCallUnestimated

/**
 * Groups a plan's steps into executions. Consecutive steps the HCA runs share one execution while it stays within
 * `maxCallsPerExecution` calls and `maxGasPerExecution` gas, overhead included. A step that waits starts a new
 * execution, since its wait counts from the ones before. Steps marked `from: "signer"` and off-chain steps stay the
 * signer's. A step is never split: one over the limits on its own is an execution of its own.
 *
 * @internal
 */
export const executions = (steps: ReadonlyArray<Plan.Step>): ReadonlyArray<Execution> => {
  const result: Array<Execution> = []
  let open: { steps: Array<Plan.Step>; calls: number; gas: bigint } | undefined
  const close = () => {
    if (open !== undefined) result.push({ kind: "hca", steps: open.steps, gas: open.gas })
    open = undefined
  }

  for (const step of steps) {
    if (step.from === "signer" || step.offchain !== undefined) {
      close()
      result.push({ kind: "signer", step })
      continue
    }

    const gas = gasOf(step)
    if (
      open !== undefined && (
        step.waitFor !== undefined || open.calls + step.calls.length > maxCallsPerExecution ||
        open.gas + gas > maxGasPerExecution
      )
    ) {
      close()
    }

    if (open === undefined) open = { steps: [], calls: 0, gas: executionOverhead }
    open.steps.push(step)
    open.calls += step.calls.length
    open.gas += gas
  }
  close()

  return result
}
