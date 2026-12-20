// The budget names the tests and sizes their timeouts, so it is read when the files load, outside any Effect. The
// nightly run and manual campaigns raise it, for example
// `ENSFORGE_FUZZ_RUNS=500 ENSFORGE_FUZZ_SEED=random pnpm test:fuzz`.
const integer = (name: string, fallback: number): number => {
  const value = process.env[name]
  if (value === undefined || value === "") return fallback

  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error(`${name} must be a positive integer, not ${value}`)

  return parsed
}

/**
 * The seed of every sequence and property run: `ENSFORGE_FUZZ_SEED`, or a fixed one. `vitest.config.ts` replaces
 * `random` with a seed it prints, so every file shares it.
 *
 * @internal
 */
export const seed = integer("ENSFORGE_FUZZ_SEED", 20_261_220)

/**
 * Sequences per run (`ENSFORGE_FUZZ_RUNS`).
 *
 * @internal
 */
export const runs = integer("ENSFORGE_FUZZ_RUNS", 60)

/**
 * The longest sequence (`ENSFORGE_FUZZ_LENGTH`).
 *
 * @internal
 */
export const maxLength = integer("ENSFORGE_FUZZ_LENGTH", 30)

/**
 * Inputs per property (`ENSFORGE_PROPERTY_RUNS`).
 *
 * @internal
 */
export const propertyRuns = integer("ENSFORGE_PROPERTY_RUNS", 50)

/**
 * A test's timeout for `units` of work that each take about `perUnit` milliseconds, with a minute to start.
 *
 * @internal
 */
export const timeoutFor = (units: number, perUnit: number): number => 60_000 + units * perUnit
