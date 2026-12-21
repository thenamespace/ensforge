import { assert, describe, it } from "@effect/vitest"

import { compareTypeCost } from "../commands/typeCost.ts"

describe("compareTypeCost", () => {
  it("fails a scenario more than 2% over its baseline, one without a baseline and a baseline without a scenario", () => {
    const report = compareTypeCost(
      { "within.ts": 1000, "over.ts": 1000, "gone.ts": 1000 },
      { "within.ts": 1020, "over.ts": 1021, "new.ts": 10 }
    )

    assert.deepStrictEqual(report.problems, [
      "over.ts: 1021 instantiations, over its baseline of 1000",
      "new.ts: 10 instantiations, no baseline",
      "gone.ts: in the baseline but not in typeperf/"
    ])
  })

  it("passes a scenario under its baseline and says the baseline can be lowered", () => {
    const report = compareTypeCost({ "a.ts": 1000 }, { "a.ts": 900 })

    assert.deepStrictEqual(report.problems, [])
    assert.include(report.lines[0], "lower the baseline with --update")
  })
})
