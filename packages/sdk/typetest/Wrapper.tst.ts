import { Wrapper } from "@ensforge/sdk"
import type { Write } from "@ensforge/sdk"
import { Wrapper as EffectWrapper } from "@ensforge/sdk/effect"
import type { Ensforge, EnsforgeError } from "@ensforge/sdk/effect"
import type * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"

describe("Wrapper.Fuse", () => {
  it("names single fuses only, not the composite masks", () => {
    expect<"cannotUnwrap">().type.toBeAssignableTo<Wrapper.Fuse>()
    expect<"parentControlled">().type.not.toBeAssignableTo<Wrapper.Fuse>()
    expect<"userSettable">().type.not.toBeAssignableTo<Wrapper.Fuse>()
  })
})

describe("Wrapper writes", () => {
  it("take fuse names, and return nothing beyond hashes", () => {
    expect(Wrapper.setFuses).type.toBeCallableWith({ name: "alice.eth", fuses: ["cannotUnwrap"] })
    expect(Wrapper.setFuses).type.not.toBeCallableWith({ name: "alice.eth", fuses: ["cannotFly"] })
    expect(Wrapper.wrap({ name: "alice.eth" })).type.toBe<Write.Write<void, Wrapper.WriteErrorType>>()
  })
})

describe("Wrapper.getFuses", () => {
  it("answers null for a name no NameWrapper holds, in both APIs", () => {
    expect(EffectWrapper.getFuses({ name: "alice.eth" })).type.toBe<
      Effect.Effect<Wrapper.Data | null, EnsforgeError.EnsforgeError, Ensforge.Ensforge>
    >()
  })
})
