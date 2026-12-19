import { Ensforge } from "@ensforge/sdk"
import { Ensforge as EffectEnsforge } from "@ensforge/sdk/effect"
import { describe, expect, it } from "tstyche"

describe("Ensforge", () => {
  it("exposes the same version as a string from both APIs", () => {
    expect(Ensforge.version).type.toBe<string>()
    expect(EffectEnsforge.version).type.toBe<string>()
  })
})
