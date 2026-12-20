import { assert, describe, it } from "@effect/vitest"
import * as Schema from "effect/Schema"

import { componentFields, missingFields, type Spec } from "../commands/openapi.ts"

const Inner = Schema.Struct({ id: Schema.String }).annotate({ identifier: "Inner" })
const Outer = Schema.Struct({
  name: Schema.String,
  inner: Schema.optional(Schema.NullOr(Inner)),
  rows: Schema.Array(Schema.Struct({ value: Schema.Number }).annotate({ identifier: "Row" }))
}).annotate({ identifier: "Outer" })

const spec = (schemas: Record<string, ReadonlyArray<string>>): Spec => ({
  components: {
    schemas: Object.fromEntries(
      Object.entries(schemas).map((
        [name, fields]
      ) => [name, { properties: Object.fromEntries(fields.map((f) => [f, {}])) }])
    )
  }
})

describe("componentFields", () => {
  it("collects the fields of every annotated Struct, through optional, nullable and array fields", () => {
    assert.deepStrictEqual(componentFields([Outer]), {
      Outer: ["name", "inner", "rows"],
      Inner: ["id"],
      Row: ["value"]
    })
  })
})

describe("missingFields", () => {
  const fields = { Outer: ["name", "inner"], Inner: ["id"], Namespace: ["networks"] }

  it("fails on fields and components bigname does not declare", () => {
    assert.deepStrictEqual(missingFields("bigname", spec({ Outer: ["name"], Namespace: ["networks"] }), fields), [
      { fatal: true, line: "bigname: Outer.inner is missing" },
      { fatal: true, line: "bigname: component Inner is missing" }
    ])
  })

  it("only notes the fields Goldsky leaves out, and reads its own component names", () => {
    assert.deepStrictEqual(
      missingFields("goldsky", spec({ Outer: ["name"], Inner: ["id"], NamespaceData: ["networks"] }), fields),
      [{ fatal: false, line: "goldsky: Outer.inner is missing" }]
    )
  })
})
