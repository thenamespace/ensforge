import { assert, describe, it } from "@effect/vitest"
import { Fuses } from "@ensforge/contracts"
import { Wrapper } from "@ensforge/sdk"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

const FuseNames = Schema.Array(Schema.Literals(Object.keys(Wrapper.fuses) as Array<Wrapper.Fuse>))
const Mask = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 0xffffffff }))
const singleFuses = Object.keys(Wrapper.fuses) as Array<Wrapper.Fuse>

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

  it.prop(
    "agrees with decodeFuses on every fuse, and ignores bits no fuse names",
    { mask: Mask },
    ({ mask }) => {
      const decoded = Wrapper.decodeFuses(mask)
      const named = Wrapper.encodeFusesUnsafe(decoded)

      return singleFuses.every((name) => Wrapper.hasFuse(mask, name) === decoded.includes(name))
        && (mask & named) === named
        && Wrapper.decodeFuses(mask & ~named).length === 0
    }
  )

  it("splits the single fuses into the owner's low 16 bits and the parent's high 16 bits", () => {
    const owner = singleFuses.filter((name) => (Wrapper.fuses[name] & 0xffff) !== 0)
    const parent = singleFuses.filter((name) => (Wrapper.fuses[name] & Fuses.nameWrapper.parentControlled) !== 0)

    assert.deepStrictEqual([...owner, ...parent].sort(), [...singleFuses].sort())
    assert.isTrue(owner.every((name) => !parent.includes(name)))
  })

  it("refuses fuse names the NameWrapper does not define", () => {
    const result = Wrapper.encodeFuses(["cannotUnwrap", "parentControlled"] as never)

    assert.strictEqual(Result.isFailure(result) ? result.failure.reason._tag : undefined, "InvalidFuses")
    assert.isFalse(Wrapper.hasFuse(0xffffffff, "parentControlled" as never))
  })
})
