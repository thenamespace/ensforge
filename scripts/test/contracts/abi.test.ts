import { assert, describe, it } from "@effect/vitest"
import { Result } from "effect"

import { type AbiItem, itemsOfType, merge, pick, signature } from "../../contracts/abi.ts"

const fn = (name: string, inputs: ReadonlyArray<string> = [], stateMutability = "view"): AbiItem => ({
  type: "function",
  name,
  inputs: inputs.map((type) => ({ type })),
  outputs: [],
  stateMutability
})

describe("signature", () => {
  it("expands tuples, so overloads that differ only in a component stay apart", () => {
    const item: AbiItem = {
      type: "function",
      name: "f",
      inputs: [{ type: "tuple[]", components: [{ type: "address" }, { type: "bytes" }] }]
    }
    assert.strictEqual(signature(item), "function f((address,bytes)[])")
  })
})

describe("merge", () => {
  it("keeps one item per signature, taking it from the first ABI that has it", () => {
    const merged = merge([[fn("owner", [], "view")], [fn("owner", [], "nonpayable"), fn("setOwner", ["address"])]])

    assert.deepStrictEqual(merged, [fn("owner", [], "view"), fn("setOwner", ["address"])])
  })

  it("orders items by type, then name, then signature, whatever the record order", () => {
    const error: AbiItem = { type: "error", name: "Unauthorised", inputs: [] }
    const constructor: AbiItem = { type: "constructor", inputs: [] }
    const merged = merge([[fn("b"), fn("a", ["uint256"]), error, fn("a"), constructor]])

    assert.deepStrictEqual(Array.from(merged, signature), [
      "constructor",
      "error Unauthorised()",
      "function a()",
      "function a(uint256)",
      "function b()"
    ])
  })
})

describe("pick", () => {
  it("takes every overload of each name", () => {
    assert.deepStrictEqual(
      pick([fn("a"), fn("a", ["uint256"]), fn("b")], ["a"]),
      Result.succeed([fn("a"), fn("a", ["uint256"])])
    )
  })

  it("names what the ABI lacks", () => {
    assert.deepStrictEqual(pick([fn("a")], ["a", "b", "c"]), Result.fail(["b", "c"]))
  })
})

describe("itemsOfType", () => {
  it("merges the items of one type across ABIs", () => {
    const error: AbiItem = { type: "error", name: "E", inputs: [] }
    assert.deepStrictEqual(itemsOfType([[fn("a"), error], [error]], "error"), [error])
  })
})
