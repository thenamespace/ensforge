import * as Arr from "effect/Array"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"

import { SetupError } from "../errors.ts"
import { readTargets, strykerConfig } from "../mutation/targets.ts"
import { Tools } from "../services/Tools.ts"

const Shared = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown))

const run = Effect.fn("mutation")(
  function*(options: {
    readonly target: Option.Option<string>
    readonly dryRun: boolean
    readonly list: boolean
    readonly concurrency: Option.Option<number>
  }) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const tools = yield* Tools
    const root = process.cwd()

    const targets = yield* readTargets(root)
    if (options.list) {
      // Tab-separated, the name first: the nightly workflow builds its matrix from the first column.
      for (const target of targets) {
        yield* Console.log(`${target.name}\t${target.threshold}\t${Arr.join(target.mutate, " ")}`)
      }
      return
    }

    const selected = Option.match(options.target, {
      onNone: () => targets,
      onSome: (name) => Arr.filter(targets, (target) => target.name === name)
    })
    if (selected.length === 0) {
      return yield* SetupError.make({
        message: `--target must be one of ${Arr.join(Arr.map(targets, (target) => target.name), ", ")}`
      })
    }

    const shared = yield* fs.readFileString(path.join(root, "stryker.config.json")).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Shared))
    )
    for (const target of selected) {
      const reports = path.join(root, "reports/mutation", target.name)
      const config = path.join(reports, "stryker.config.json")
      yield* fs.makeDirectory(reports, { recursive: true })
      yield* fs.writeFileString(
        config,
        JSON.stringify(
          strykerConfig(shared, target, {
            dryRun: options.dryRun,
            concurrency: Option.getOrUndefined(options.concurrency)
          }),
          null,
          2
        )
      )

      // Stryker exits non-zero when the tests fail without mutants or the score is under the target's threshold.
      yield* tools.run("pnpm", ["exec", "stryker", "run", config], { inherit: true })
    }
  },
  Effect.catchTags({
    PlatformError: (cause) => SetupError.make({ message: String(cause) }),
    SchemaError: (cause) => SetupError.make({ message: String(cause) })
  })
)

/**
 * `mutation [--target <name>] [--dry-run] [--concurrency <n>] [--list]`: runs Stryker over the targets in
 * `packages/<package>/mutation/targets.json`, writing reports to `reports/mutation/<target>/`.
 */
export const mutation = Command.make(
  "mutation",
  {
    target: Flag.String("target").pipe(
      Flag.optional,
      Flag.withDescription("Run one target (default: every target, one after another)")
    ),
    dryRun: Flag.Boolean("dry-run").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Run the target's tests once against the instrumented code, with no mutant active")
    ),
    concurrency: Flag.Int("concurrency").pipe(
      Flag.optional,
      Flag.withDescription("Test runners Stryker starts at once (default: stryker.config.json's)")
    ),
    list: Flag.Boolean("list").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Print each target's name, threshold and mutated files, and run nothing")
    )
  },
  run
).pipe(Command.withDescription("Mutation-test the sdk and react targets with Stryker"))
