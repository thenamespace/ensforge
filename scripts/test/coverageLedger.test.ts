import { assert, describe, it } from "@effect/vitest"

import { deriveLedger } from "../commands/coverageLedger.ts"

const axes = [
  { path: "labels.json", axis: "L", title: "Labels", cases: [{ id: "L01", notApplicable: "upstream's behaviour" }] },
  { path: "ownership.json", axis: "O", title: "Ownership", cases: [{ id: "O01" }, { id: "O02" }] },
  { path: "matrix-ownership.json", axis: "M:A", title: "Matrix", cases: [{ id: "M:A2" }] }
]

describe("deriveLedger", () => {
  it("counts tagged cases as tested and fixture-only cases as pending, for the catalog and each axis", () => {
    const ledger = deriveLedger({
      axes,
      tests: [{ path: "a.test.ts", source: `it.effect("x", () => run, { meta: { cases: ["O01"] } })` }],
      fixtures: [{ path: "f.ts", source: `define({\n  cases: [\n    "O02",\n    "M:A2"\n  ]\n})` }]
    })

    assert.deepStrictEqual(ledger, {
      cases: 4,
      tested: 1,
      notApplicable: 1,
      pending: ["O02", "M:A2"],
      axes: [
        { axis: "L", title: "Labels", cases: 1, tested: 0, notApplicable: 1, pending: [] },
        { axis: "O", title: "Ownership", cases: 2, tested: 1, notApplicable: 0, pending: ["O02"] },
        { axis: "M:A", title: "Matrix", cases: 1, tested: 0, notApplicable: 0, pending: ["M:A2"] }
      ],
      problems: []
    })
  })

  it("reports unknown ids, n/a cases that are tagged or seeded, and catalog mistakes", () => {
    const ledger = deriveLedger({
      axes: [...axes, { path: "hierarchy.json", axis: "H", title: "Hierarchy", cases: [{ id: "O01" }] }],
      tests: [{ path: "a.test.ts", source: `{ meta: { cases: ["L01", "Q01"] } }` }],
      fixtures: [{ path: "f.ts", source: `cases: ["L01", "Q02"]` }]
    })

    assert.deepStrictEqual(ledger.problems, [
      "hierarchy.json: O01 appears more than once",
      "hierarchy.json: O01 is not a H case",
      "a.test.ts: tags L01, which the catalog marks n/a",
      "a.test.ts: unknown case Q01",
      "f.ts: seeds L01, which the catalog marks n/a",
      "f.ts: unknown case Q02"
    ])
  })
})
