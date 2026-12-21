import { assert, describe, it } from "@effect/vitest"

import { overBudget } from "../../ciBudget/budget.ts"

const run = (minutes: number) => ({
  createdAt: "2026-12-10T00:00:00Z",
  updatedAt: new Date(Date.parse("2026-12-10T00:00:00Z") + minutes * 60_000).toISOString()
})

describe("overBudget", () => {
  it("passes runs within both budgets", () => {
    assert.deepStrictEqual(overBudget([run(4), run(5), run(6), run(9)], { p50: 6, p95: 10 }), [])
  })

  it("names each percentile over its budget", () => {
    assert.deepStrictEqual(overBudget([run(4), run(7), run(8), run(20)], { p50: 6, p95: 10 }), [
      "p50 wall time 7.0 min is over the 6 min budget",
      "p95 wall time 20.0 min is over the 10 min budget"
    ])
  })

  it("compares against decimal budgets", () => {
    assert.deepStrictEqual(overBudget([run(3), run(3.4), run(3.6), run(4.9)], { p50: 3.5, p95: 5 }), [])
    assert.deepStrictEqual(overBudget([run(3), run(3.6), run(3.7), run(4.9)], { p50: 3.5, p95: 5 }), [
      "p50 wall time 3.6 min is over the 3.5 min budget"
    ])
  })

  it("fails when there is nothing to measure", () => {
    assert.deepStrictEqual(overBudget([], { p50: 3.5, p95: 5 }), ["no successful runs to measure"])
  })
})
