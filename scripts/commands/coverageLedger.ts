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
const fixtures = "packages/sdk/test/devnet/fixtures/**/*.ts"

const Cases = Schema.Array(Schema.Struct({ id: Schema.String }))
const Reasons = Schema.Record(Schema.String, Schema.String)

/** A file the ledger reads: its path for the report, and its source. */
export interface Source {
  readonly path: string
  readonly source: string
}

/** What the ledger derived: case counts, the pending ids, and one line per problem. */
export interface Ledger {
  readonly cases: number
  readonly tested: number
  readonly notApplicable: number
  readonly pending: ReadonlyArray<string>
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
 * Derives the coverage ledger. A case is tested when a test declares it, n/a when `na.json` gives a reason, and
 * pending otherwise; fixtures only seed cases, so they never make one tested. Problems: duplicate catalog ids,
 * reasons or declarations for ids the catalog lacks, tests that declare an n/a case, and fixtures that seed one.
 */
export const deriveLedger = (input: {
  readonly ids: ReadonlyArray<string>
  readonly reasons: Readonly<Record<string, string>>
  readonly tests: ReadonlyArray<Source>
  readonly fixtures: ReadonlyArray<Source>
}): Ledger => {
  const known = new Set<string>()
  const notApplicable = new Set(Object.keys(input.reasons))
  const tested = new Set<string>()
  const problems: Array<string> = []

  for (const id of input.ids) {
    if (known.has(id)) problems.push(`cases.json: ${id} appears more than once`)
    known.add(id)
  }
  for (const id of notApplicable) {
    if (!known.has(id)) problems.push(`na.json: ${id} is not in the catalog`)
  }

  for (const { path, source } of input.tests) {
    for (const id of declaredCases(source)) {
      if (!known.has(id)) problems.push(`${path}: unknown case ${id}`)
      else if (notApplicable.has(id)) problems.push(`${path}: tags ${id}, which na.json marks n/a`)
      else tested.add(id)
    }
  }
  for (const { path, source } of input.fixtures) {
    for (const id of declaredCases(source)) {
      if (!known.has(id)) problems.push(`${path}: unknown case ${id}`)
      else if (notApplicable.has(id)) problems.push(`${path}: seeds ${id}, which na.json marks n/a`)
    }
  }

  return {
    cases: known.size,
    tested: tested.size,
    notApplicable: Arr.filter(Array.from(notApplicable), (id) => known.has(id)).length,
    pending: Array.from(known).filter((id) => !tested.has(id) && !notApplicable.has(id)),
    problems
  }
}

const run = Effect.fn("coverageLedger")(
  function*(strict: boolean) {
    const fs = yield* FileSystem.FileSystem
    const read = (path: string) => fs.readFileString(path).pipe(Effect.map((source) => ({ path, source })))

    const ids = yield* fs.readFileString(`${catalog}/cases.json`).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Cases))),
      Effect.map(Arr.map(({ id }) => id))
    )
    const reasons = yield* fs.readFileString(`${catalog}/na.json`).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Reasons)))
    )
    const ledger = deriveLedger({
      ids,
      reasons,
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
