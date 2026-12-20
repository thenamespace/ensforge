import { assert, describe, it } from "@effect/vitest"
import { Wrapper } from "@ensforge/sdk"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

const FuseNames = Schema.Array(Schema.Literals(Object.keys(Wrapper.fuses) as Array<Wrapper.Fuse>))

describe("Wrapper", () => {
  it.prop(
    "reads back the fuses a mask is built from",
    { names: FuseNames },
    ({ names }) => {
      const decoded = Wrapper.decodeFuses(Wrapper.encodeFusesUnsafe(names))

      return decoded.length === new Set(names).size && decoded.every((name) => names.includes(name))
    }
  )

  it.prop(
    "burns every fuse in a mask built from its names",
    { names: FuseNames },
    ({ names }) => Wrapper.hasFuse(Wrapper.encodeFusesUnsafe(names), names)
  )

  it("refuses fuse names the NameWrapper does not define", () => {
    const result = Wrapper.encodeFuses(["cannotUnwrap", "parentControlled"] as never)

    assert.strictEqual(Result.isFailure(result) ? result.failure.reason._tag : undefined, "InvalidFuses")
    assert.isFalse(Wrapper.hasFuse(0xffffffff, "parentControlled" as never))
  })
})
