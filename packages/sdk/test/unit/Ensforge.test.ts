import { describe, expect, it } from "@effect/vitest"
import { Ensforge } from "@ensforge/sdk"

import manifest from "../../package.json" with { type: "json" }

describe("Ensforge", () => {
  it("reports the version in package.json", () => {
    expect(Ensforge.version).toBe(manifest.version)
  })
})
