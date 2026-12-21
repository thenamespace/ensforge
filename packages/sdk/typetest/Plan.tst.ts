import type { Plan } from "@ensforge/sdk"
import { describe, expect, it } from "tstyche"
import type { Address } from "viem"

declare const change: Plan.Change

describe("Plan.Change", () => {
  it("narrows by field to the change's identifiers and values", () => {
    if (change.field === "text") {
      expect(change.key).type.toBe<string>()
      expect(change.after).type.toBe<string | null>()
    }
    if (change.field === "roles") expect(change.account).type.toBe<Address>()
    if (change.field === "expiry") expect(change.before).type.toBe<bigint | null>()
    if (change.field === "primaryName") expect<typeof change>().type.not.toHaveProperty("name")
  })
})
