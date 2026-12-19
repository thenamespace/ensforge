import { assert, describe, it } from "@effect/vitest"
import * as Promises from "@ensforge/sdk"
import * as Effects from "@ensforge/sdk/effect"

// Names only one API has, and why: the Effect API adds the service and its layers.
const effectOnly: Readonly<Record<string, ReadonlyArray<string>>> = {
  Ensforge: ["Ensforge", "layer", "layerViem"]
}

describe("API parity", () => {
  it("exports the same modules from both entry points", () => {
    assert.sameMembers(Object.keys(Effects), Object.keys(Promises))
  })

  it("exports the same runtime names from each module of both APIs", () => {
    for (const [module, promise] of Object.entries(Promises)) {
      const effect: object = Reflect.get(Effects, module)
      const extra = effectOnly[module] ?? []

      assert.sameMembers(
        Object.keys(effect).filter((name) => !extra.includes(name)),
        Object.keys(promise),
        `${module} differs between the Promise and Effect APIs`
      )
    }
  })
})
