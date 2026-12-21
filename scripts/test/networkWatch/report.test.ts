import { assert, describe, it } from "@effect/vitest"

import { renderReport } from "../../networkWatch/report.ts"

describe("renderReport", () => {
  it("says the watch is clean when nothing was found", () => {
    const report = renderReport({ date: "2026-12-20", areas: ["upstream", "code"], findings: [] })

    assert.include(report, "Run on 2026-12-20. Areas: upstream, code.")
    assert.include(report, "No drift")
  })

  it("groups drift before unreachable checks, by area in the order given", () => {
    const report = renderReport({
      date: "2026-12-20",
      areas: ["upstream", "code"],
      findings: [
        { area: "code", kind: "drift", message: "v1.registry has no code" },
        { area: "upstream", kind: "unreachable", message: "GitHub failed" },
        { area: "upstream", kind: "drift", message: "v2.0.3 released" }
      ]
    })

    const order = [
      "## Drift",
      "### upstream",
      "- v2.0.3 released",
      "### code",
      "- v1.registry has no code",
      "## Unreachable"
    ]
      .map((line) => report.indexOf(line))
    assert.deepStrictEqual(order, [...order].sort((a, b) => a - b))
    assert.isFalse(order.includes(-1))
    assert.notInclude(report, "No drift")
  })
})
