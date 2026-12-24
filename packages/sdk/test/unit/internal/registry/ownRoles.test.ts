import { assert, describe, it } from "@effect/vitest"
import { ownRoles } from "@ensforge/sdk/internal/registry/ownRoles"
import * as Result from "effect/Result"

// Two roles in their nybbles. The owner holds both.
const a = 0x01n
const b = 0x10n
const owner = a | b

describe("ownRoles", () => {
  it("tells an operator's own roles from the owner's merged into them, by the assignee counts", () => {
    const rows = [
      ["no operator", [owner, a], [false, false], 0x12n, [owner, a]],
      ["an operator with no roles of its own", [owner, owner], [false, true], 0x11n, [owner, 0n]],
      ["an operator that also holds a role of the owner's", [owner, owner], [false, true], 0x12n, [owner, a]],
      ["two operators that both do", [owner, owner, owner], [false, true, true], 0x13n, [owner, a, a]],
      ["one of two operators", [owner, owner, owner], [false, true, true], 0x12n, "ambiguous"],
      ["a holder nobody listed", [owner, a], [false, false], 0x13n, "unlisted"],
      ["more holders than operators", [owner, owner], [false, true], 0x13n, "unlisted"]
    ] as const

    for (const [row, read, operators, counts, expected] of rows) {
      const own = ownRoles({ read, operators, ownerRoles: owner, counts })

      assert.deepStrictEqual(Result.merge(own), expected, row)
    }
  })
})
