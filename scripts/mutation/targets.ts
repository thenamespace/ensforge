import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import { globSync } from "glob"

import { CheckFailed } from "../errors.ts"

const Targets = Schema.fromJsonString(
  Schema.Record(
    Schema.String,
    Schema.Struct({
      mutate: Schema.NonEmptyArray(Schema.String),
      tests: Schema.NonEmptyArray(Schema.String),
      threshold: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100 }))
    })
  )
)

/**
 * One mutation target: the files Stryker mutates, the test files that must kill the mutants (unit and chain tests
 * alike, each runs in the Vitest project that includes it) and the score below which the run fails. Paths are
 * relative to the repository root.
 */
export interface Target {
  readonly name: string
  readonly mutate: ReadonlyArray<string>
  readonly tests: ReadonlyArray<string>
  readonly threshold: number
}

/**
 * The targets of every `packages/<package>/mutation/targets.json` under `root`, in package order. Fails when two
 * targets share a name or a pattern matches no file, since a target that mutates or runs nothing passes silently.
 */
export const readTargets = Effect.fn("readTargets")(function*(root: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path

  const targets: Array<Target> = []
  const problems: Array<string> = []
  for (const file of globSync("packages/*/mutation/targets.json", { cwd: root, posix: true }).sort()) {
    const packageDir = path.dirname(path.dirname(file))
    const entries = yield* fs.readFileString(path.join(root, file)).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Targets))
    )

    for (const [name, entry] of Object.entries(entries)) {
      if (targets.some((target) => target.name === name)) problems.push(`${file}: ${name} is defined twice`)

      const mutate = Arr.map(entry.mutate, (pattern) => `${packageDir}/${pattern}`)
      const tests = Arr.map(entry.tests, (pattern) => `${packageDir}/${pattern}`)
      for (const pattern of [...mutate, ...tests]) {
        if (globSync(pattern, { cwd: root }).length === 0) problems.push(`${file}: ${name}: ${pattern} matches no file`)
      }

      targets.push({ name, mutate, tests, threshold: entry.threshold })
    }
  }

  if (problems.length > 0) return yield* CheckFailed.make({ check: "mutation", problems })

  return targets
})

/**
 * The Stryker config of one run: the shared options (`stryker.config.json`) with the target's files, its break
 * threshold, and its own report and sandbox folders, so targets can run side by side. `dryRun` runs the tests once
 * against the instrumented code, with no mutant active.
 */
export const strykerConfig = (
  shared: Readonly<Record<string, unknown>>,
  target: Target,
  options: { readonly dryRun: boolean; readonly concurrency?: number | undefined }
): Record<string, unknown> => ({
  ...shared,
  ...(options.concurrency === undefined ? {} : { concurrency: options.concurrency }),
  mutate: target.mutate,
  testFiles: target.tests,
  thresholds: { high: 100, low: target.threshold, break: target.threshold },
  htmlReporter: { fileName: `reports/mutation/${target.name}/index.html` },
  jsonReporter: { fileName: `reports/mutation/${target.name}/mutation.json` },
  tempDirName: `.stryker-tmp/${target.name}`,
  dryRunOnly: options.dryRun
})
