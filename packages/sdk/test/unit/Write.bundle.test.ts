import { assert, describe, it } from "@effect/vitest"
import type { Plan } from "@ensforge/sdk"
import { group } from "@ensforge/sdk/internal/write/bundle"
import * as Schema from "effect/Schema"

const call: Plan.Call = { to: "0x00000000000000000000000000000000000000aa", data: "0x", value: 0n }
const offchain: Plan.OffchainWrite = {
  url: "https://gateway.example",
  domain: { name: "DatabaseResolver", version: "1", chainId: 1n, verifyingContract: call.to },
  message: { data: "0x", sender: call.to, expirationTimestamp: 0n }
}
const Count = (maximum: number) => Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 0, maximum })))
const Steps = Schema.Array(Schema.Struct({ calls: Count(4), waits: Schema.Boolean, offchain: Schema.Boolean }))

const stepsOf = (shapes: typeof Steps.Type): ReadonlyArray<Plan.Step> =>
  shapes.map((shape, index) => ({
    id: String(index),
    description: "",
    calls: Array.from({ length: shape.calls }, () => call),
    ...(shape.waits ? { waitFor: { seconds: 60n } } : {}),
    ...(shape.offchain ? { offchain } : {})
  }))

describe("Write bundles", () => {
  it.prop(
    "keep step order, stay within maxCalls when they join steps, and never span a wait or an off-chain step",
    {
      shapes: Steps,
      maxCalls: Count(12).pipe(Schema.check(Schema.isGreaterThanOrEqualTo(1))),
      bundled: Schema.Boolean
    },
    ({ bundled, maxCalls, shapes }) => {
      const steps = stepsOf(shapes)

      const groups = group(steps, { maxCalls, bundled })

      return groups.flat().map((step) => step.id).join() === steps.map((step) => step.id).join()
        && groups.every((members) =>
          members.length === 1
          || (bundled
            && members.reduce((total, step) => total + step.calls.length, 0) <= maxCalls
            && members.slice(1).every((step) => step.waitFor === undefined)
            && members.every((step) => step.offchain === undefined))
        )
    }
  )

  it("sends off-chain steps and the steps `alone` names in groups of their own", () => {
    const steps: ReadonlyArray<Plan.Step> = [
      { id: "a", description: "", calls: [call] },
      { id: "b", description: "", calls: [call] },
      { id: "c", description: "", calls: [], offchain },
      { id: "d", description: "", calls: [call] },
      { id: "e", description: "", calls: [call] }
    ]

    const groups = group(steps, { maxCalls: 10, bundled: true, alone: (step) => step.id === "d" })

    assert.deepStrictEqual(groups.map((members) => members.map((step) => step.id)), [["a", "b"], ["c"], ["d"], ["e"]])
  })
})
