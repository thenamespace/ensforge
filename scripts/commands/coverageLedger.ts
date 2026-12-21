import * as Arr from "effect/Array"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Schema from "effect/Schema"
import { globSync } from "glob"

import { CheckFailed, SetupError } from "../errors.ts"

const catalog = "packages/sdk/test/fixtures/catalog"
const tests = "packages/*/test/**/*.test.ts"
const fixtures = "packages/testing/src/internal/fixtures/**/*.ts"

const Axis = Schema.Struct({
  axis: Schema.String,
  title: Schema.String,
  cases: Schema.Array(Schema.Struct({ id: Schema.String, notApplicable: Schema.optional(Schema.String) }))
})

/** A file the ledger reads: its path for the report, and its source. */
export interface Source {
  readonly path: string
  readonly source: string
}

/** One catalog file: an axis and its cases, each with the reason ensforge does not test it, if it does not. */
export interface AxisFile {
  readonly path: string
  readonly axis: string
  readonly title: string
  readonly cases: ReadonlyArray<{ readonly id: string; readonly notApplicable?: string | undefined }>
}

/** The counts of one axis, or of the whole catalog. */
export interface Counts {
  readonly cases: number
  readonly tested: number
  readonly notApplicable: number
  readonly pending: ReadonlyArray<string>
}

/** What the ledger derived: the catalog's counts, each axis's, and one line per problem. */
export interface Ledger extends Counts {
  readonly axes: ReadonlyArray<Counts & { readonly axis: string; readonly title: string }>
  readonly problems: ReadonlyArray<string>
}

/**
 * The case ids a file declares, in order: every string in a `cases: [...]` literal, which is a test's
 * `meta: { cases }` or the cases a fixture seeds. Only literals count, so the ledger needs no import of the file.
 */
export const declaredCases = (source: string): Array<string> =>
  Arr.flatMap(
    Array.from(source.matchAll(/\bcases:\s*\[([^\]]*)\]/gu)),
    ([, list]) => Array.from((list ?? "").matchAll(/"([^"]+)"/gu), ([, id]) => id ?? "")
  )

/**
 * Derives the coverage ledger. A case is tested when a test declares it, n/a when the catalog gives a reason, and
 * pending otherwise; fixtures only seed cases, so they never make one tested. Problems: ids that appear twice or sit
 * in another axis's file, declarations of unknown ids, tests that declare an n/a case, and fixtures that seed one.
 */
export const deriveLedger = (input: {
  readonly axes: ReadonlyArray<AxisFile>
  readonly tests: ReadonlyArray<Source>
  readonly fixtures: ReadonlyArray<Source>
}): Ledger => {
  const known = new Set<string>()
  const notApplicable = new Set<string>()
  const tested = new Set<string>()
  const problems: Array<string> = []

  for (const { path, axis, cases } of input.axes) {
    for (const { id, notApplicable: reason } of cases) {
      if (known.has(id)) problems.push(`${path}: ${id} appears more than once`)
      if (!new RegExp(`^${axis}\\d+$`, "u").test(id)) problems.push(`${path}: ${id} is not a ${axis} case`)
      known.add(id)
      if (reason !== undefined) notApplicable.add(id)
    }
  }

  for (const { path, source } of input.tests) {
    for (const id of declaredCases(source)) {
      if (!known.has(id)) problems.push(`${path}: unknown case ${id}`)
      else if (notApplicable.has(id)) problems.push(`${path}: tags ${id}, which the catalog marks n/a`)
      else tested.add(id)
    }
  }
  for (const { path, source } of input.fixtures) {
    for (const id of declaredCases(source)) {
      if (!known.has(id)) problems.push(`${path}: unknown case ${id}`)
      else if (notApplicable.has(id)) problems.push(`${path}: seeds ${id}, which the catalog marks n/a`)
    }
  }

  const count = (ids: ReadonlyArray<string>): Counts => ({
    cases: ids.length,
    tested: ids.filter((id) => tested.has(id)).length,
    notApplicable: ids.filter((id) => notApplicable.has(id)).length,
    pending: ids.filter((id) => !tested.has(id) && !notApplicable.has(id))
  })

  return {
    ...count(Array.from(known)),
    axes: input.axes.map(({ axis, title, cases }) => ({ axis, title, ...count(cases.map(({ id }) => id)) })),
    problems
  }
}

const run = Effect.fn("coverageLedger")(
  function*(strict: boolean) {
    const fs = yield* FileSystem.FileSystem
    const read = (path: string) => fs.readFileString(path).pipe(Effect.map((source) => ({ path, source })))

    const axes = yield* Effect.forEach(globSync(`${catalog}/*.json`).sort(), (path) =>
      fs.readFileString(path).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Axis))),
        Effect.map((axis) => ({ path, ...axis }))
      ))
    const ledger = deriveLedger({
      axes,
      tests: yield* Effect.forEach(globSync(tests).sort(), read),
      fixtures: yield* Effect.forEach(globSync(fixtures).sort(), read)
    })

    const problems = strict && ledger.pending.length > 0
      ? [...ledger.problems, `${ledger.pending.length} cases are pending: ${ledger.pending.join(", ")}`]
      : ledger.problems
    if (problems.length > 0) return yield* CheckFailed.make({ check: "coverage-ledger", problems })

    yield* Console.log(
      `coverage-ledger: ${ledger.cases} cases, ${ledger.tested} tested, ${ledger.notApplicable} n/a, ${ledger.pending.length} pending`
    )
    for (const axis of ledger.axes) {
      if (axis.pending.length > 0) {
        yield* Console.log(`  ${axis.axis} ${axis.title}: ${axis.pending.length} pending (${axis.pending.join(" ")})`)
      }
    }
  },
  Effect.catchTags({
    PlatformError: (cause) => SetupError.make({ message: String(cause) }),
    SchemaError: (cause) => SetupError.make({ message: `${catalog}: ${cause}` })
  })
)

/** `coverage-ledger [--strict]`: which catalog cases the tests tag, which are n/a, and which are still pending. */
export const coverageLedger = Command.make(
  "coverage-ledger",
  {
    strict: Flag.Boolean("strict").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Fail on pending cases too")
    )
  },
  ({ strict }) => run(strict)
).pipe(Command.withDescription("Derive the edge-case catalog's coverage from the cases tests and fixtures declare"))
