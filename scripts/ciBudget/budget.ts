// CI slows down quietly: a wall time budget, checked against recent runs, makes it fail instead.
import { Array as Arr, Number as Num } from "effect"

/** A finished workflow run, as `gh run list --json createdAt,updatedAt` gives it. */
export interface Run {
  readonly createdAt: string
  readonly updatedAt: string
}

/** The `p`th percentile (0 to 100) of `values`, nearest rank. */
export const percentile = (values: ReadonlyArray<number>, p: number): number => {
  const sorted = Arr.sort(values, Num.Order)

  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)]!
}

/** Each run's wall time, from creation (queueing included) to its last update, in minutes. */
export const wallMinutes = (runs: ReadonlyArray<Run>): Array<number> =>
  Arr.map(runs, (run) => (Date.parse(run.updatedAt) - Date.parse(run.createdAt)) / 60_000)

/** The budget lines `runs` break: their wall time's p50 and p95 against the limits, in minutes (decimals allowed). */
export const overBudget = (
  runs: ReadonlyArray<Run>,
  budget: { readonly p50: number; readonly p95: number }
): Array<string> => {
  if (runs.length === 0) return ["no successful runs to measure"]

  const walls = wallMinutes(runs)

  return Arr.flatMap([["p50", budget.p50], ["p95", budget.p95]] as const, ([name, limit]) => {
    const wall = percentile(walls, name === "p50" ? 50 : 95)

    return wall > limit ? [`${name} wall time ${wall.toFixed(1)} min is over the ${limit} min budget`] : []
  })
}
