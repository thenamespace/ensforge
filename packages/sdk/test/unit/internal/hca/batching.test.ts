import { assert, describe, it } from "@effect/vitest"
import type { Plan } from "@ensforge/sdk"
import { executions } from "@ensforge/sdk/internal/hca/batching"

const target = "0x00000000000000000000000000000000000000aa"
const step = (id: string, calls: number, extra: Partial<Plan.Step> = {}): Plan.Step => ({
  id,
  description: id,
  calls: Array.from({ length: calls }, () => ({ to: target, data: "0x", value: 0n })),
  ...extra
})
const shape = (steps: ReadonlyArray<Plan.Step>) =>
  executions(steps).map((execution) =>
    execution.kind === "signer" ? `signer:${execution.step.id}` : execution.steps.map(({ id }) => id).join("+")
  )

describe("HCA executions", () => {
  it("runs consecutive steps as one execution, and keeps the signer's steps apart", () => {
    const steps = [step("a", 1), step("b", 2), step("approve", 1, { from: "signer" }), step("c", 1)]

    assert.deepStrictEqual(shape(steps), ["a+b", "signer:approve", "c"])
  })

  it("starts a new execution past 32 calls, never splitting a step", () => {
    const steps = [step("a", 20), step("b", 12), step("c", 1), step("big", 40)]

    assert.deepStrictEqual(shape(steps), ["a+b", "c", "big"])
  })

  it("starts a new execution past 15M gas, counting 200k per call without an estimate and 100k overhead", () => {
    const steps = [step("a", 1, { gas: 10_000_000n }), step("b", 1, { gas: 4_900_000n }), step("c", 1)]

    const result = executions(steps)

    assert.deepStrictEqual(shape(steps), ["a+b", "c"])
    assert.deepStrictEqual(result.map((execution) => execution.kind === "hca" ? execution.gas : 0n), [
      15_000_000n,
      300_000n
    ])
  })

  it("starts a new execution at a step that waits", () => {
    const steps = [step("commit", 1), step("register", 1, { waitFor: { seconds: 60n } })]

    assert.deepStrictEqual(shape(steps), ["commit", "register"])
  })
})
