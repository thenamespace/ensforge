import { assert, describe, it } from "@effect/vitest"

import { deriveLedger } from "../commands/coverageLedger.ts"

const ids = ["L01", "O01", "O02", "M:A2"]
const reasons = { L01: "upstream's behaviour" }

describe("deriveLedger", () => {
  it("counts tagged cases as tested and fixture-only cases as pending", () => {
    const ledger = deriveLedger({
      ids,
      reasons,
      tests: [{ path: "a.test.ts", source: `it.effect("x", () => run, { meta: { cases: ["O01"] } })` }],
      fixtures: [{ path: "f.ts", source: `define({\n  cases: [\n    "O02",\n    "M:A2"\n  ]\n})` }]
    })

    assert.deepStrictEqual(ledger, {
      cases: 4,
      tested: 1,
      notApplicable: 1,
      pending: ["O02", "M:A2"],
      problems: []
    })
  })

  it("reports unknown ids, n/a cases that are tagged or seeded, and catalog mistakes", () => {
    const ledger = deriveLedger({
      ids: [...ids, "O01"],
      reasons: { ...reasons, X99: "gone" },
      tests: [{ path: "a.test.ts", source: `{ meta: { cases: ["L01", "Q01"] } }` }],
      fixtures: [{ path: "f.ts", source: `cases: ["L01", "Q02"]` }]
    })

    assert.deepStrictEqual(ledger.problems, [
      "cases.json: O01 appears more than once",
      "na.json: X99 is not in the catalog",
      "a.test.ts: tags L01, which na.json marks n/a",
      "a.test.ts: unknown case Q01",
      "f.ts: seeds L01, which na.json marks n/a",
      "f.ts: unknown case Q02"
    ])
  })
})
