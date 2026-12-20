import * as Arr from "effect/Array"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"
import { globSync } from "glob"

import { CheckFailed, SetupError, ToolFailed } from "../errors.ts"
import { publishablePackages } from "../publishable.ts"
import { Tools } from "../services/Tools.ts"

/** How far a scenario's instantiations may grow over its baseline before the check fails: about 2%. */
export const tolerance = 0.02

const Baseline = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Number))

/** The report of a package's scenarios against their baselines. */
export interface TypeCostReport {
  readonly lines: ReadonlyArray<string>
  readonly problems: ReadonlyArray<string>
}

/**
 * Compares the instantiations each scenario costs with its baseline. A scenario more than `tolerance` over its
 * baseline, a scenario without one and a baseline without a scenario are problems; a scenario well under is reported,
 * so the baseline can be lowered.
 */
export const compareTypeCost = (
  baseline: Readonly<Record<string, number>>,
  counts: Readonly<Record<string, number>>
): TypeCostReport => {
  const lines: Array<string> = []
  const problems: Array<string> = []

  for (const [scenario, count] of Object.entries(counts)) {
    const budget = baseline[scenario]
    if (budget === undefined) {
      problems.push(`${scenario}: ${count} instantiations, no baseline`)
      continue
    }

    const change = budget === 0 ? 0 : (count - budget) / budget
    const percent = `${change >= 0 ? "+" : ""}${(change * 100).toFixed(1)}%`
    const lower = change < -tolerance ? "; lower the baseline with --update" : ""
    lines.push(`${Str.padStart(9)(String(count))}  ${scenario} (baseline ${budget}, ${percent}${lower})`)
    if (change > tolerance) problems.push(`${scenario}: ${count} instantiations, over its baseline of ${budget}`)
  }

  for (const scenario of Object.keys(baseline)) {
    if (!(scenario in counts)) problems.push(`${scenario}: in the baseline but not in typeperf/`)
  }

  return { lines, problems }
}

/**
 * Type-checks `file` alone with the options of `project`, and returns the instantiations the checker made. Each file
 * is its own program, so one scenario's types never warm the checker for another.
 */
const measure = Effect.fn("typeCost.measure")(function*(project: string, file: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tools = yield* Tools

  const folder = yield* fs.makeTempDirectoryScoped({ prefix: "type-cost-" })
  const config = path.join(folder, "tsconfig.json")
  yield* fs.writeFileString(config, JSON.stringify({ extends: project, include: [], files: [file] }))

  const output = yield* tools.run("pnpm", ["exec", "tsc", "-p", config, "--extendedDiagnostics", "--pretty", "false"])
  const instantiations = /^Instantiations:\s+(\d+)$/m.exec(output)?.[1]
  if (instantiations === undefined) return yield* ToolFailed.make({ tool: "tsc --extendedDiagnostics", output })

  return Number(instantiations)
}, Effect.scoped)

const run = Effect.fn("typeCost")(
  function*(update: boolean) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const root = process.cwd()

    const problems: Array<string> = []
    for (const pkg of yield* publishablePackages(root)) {
      const folder = path.join(pkg.dir, "typeperf")
      const project = path.join(folder, "tsconfig.json")
      if (!(yield* fs.exists(project))) continue

      const scenarios = Arr.sort(globSync("*.ts", { cwd: folder }), Order.String)
      const counts = Object.fromEntries(
        yield* Effect.forEach(
          scenarios,
          (scenario) =>
            Effect.map(measure(project, path.join(folder, scenario)), (count) => [scenario, count] as const),
          { concurrency: 4 }
        )
      )

      const baselineFile = path.join(folder, "baseline.json")
      if (update) {
        yield* fs.writeFileString(baselineFile, `${JSON.stringify(counts, null, 2)}\n`)
        yield* Console.log(`type-cost: wrote ${path.relative(root, baselineFile)}`)
        continue
      }

      const baseline = (yield* fs.exists(baselineFile))
        ? yield* fs.readFileString(baselineFile).pipe(Effect.flatMap(Schema.decodeUnknownEffect(Baseline)))
        : {}
      const report = compareTypeCost(baseline, counts)
      yield* Console.log(Arr.join([pkg.name, ...report.lines], "\n"))
      problems.push(...report.problems.map((problem) => `${pkg.name} ${problem}`))
    }

    if (problems.length > 0) {
      return yield* CheckFailed.make({
        check: "type-cost",
        problems: [...problems, "fix the types, or record a deliberate change with `pnpm type-cost --update`"]
      })
    }

    if (!update) yield* Console.log("type-cost: ok")
  },
  Effect.catchTags({
    PlatformError: (cause) => SetupError.make({ message: String(cause) }),
    SchemaError: (cause) => SetupError.make({ message: String(cause) })
  })
)

/** `type-cost`: type-checks each package's `typeperf/` scenarios against the build and compares their cost. */
export const typeCost = Command.make("type-cost", {
  update: Flag.Boolean("update").pipe(
    Flag.withDefault(false),
    Flag.withDescription("Record the current instantiation counts as the baselines")
  )
}, ({ update }) => run(update)).pipe(
  Command.withDescription(
    "Type-check each package's `typeperf/` scenarios against the build and fail when one costs more than its baseline"
  )
)
