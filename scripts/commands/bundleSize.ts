import * as Command from "effect/cli/Command"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"

import { measure } from "../bundleSize/measure.ts"
import { CheckFailed, SetupError } from "../errors.ts"
import { publishablePackages } from "../publishable.ts"

const Budgets = Schema.fromJsonString(
  Schema.Record(
    Schema.String,
    Schema.Struct({
      source: Schema.String,
      bytes: Schema.Number,
      // Modules left out of the bundle (`viem/...`) the scenario must not import up front.
      forbidden: Schema.optionalKey(Schema.Array(Schema.String))
    })
  )
)

const run = Effect.fn("bundleSize")(
  function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const root = process.cwd()

    const problems: Array<string> = []
    for (const pkg of yield* publishablePackages(root)) {
      const file = path.join(pkg.dir, "bundle/budgets.json")
      if (!(yield* fs.exists(file))) continue

      const budgets = yield* fs.readFileString(file).pipe(Effect.flatMap(Schema.decodeUnknownEffect(Budgets)))
      const sizes = yield* Effect.forEach(
        Object.entries(budgets),
        ([scenario, budget]) => Effect.map(measure(root, budget.source), (size) => ({ scenario, budget, size })),
        { concurrency: "unbounded" }
      )

      for (const { budget, scenario, size } of sizes) {
        const lazy = size.lazy === 0 ? "" : `, ${size.lazy} B on demand`
        yield* Console.log(`${Str.padStart(8)(String(size.initial))} B  ${pkg.name}: ${scenario}${lazy}`)
        if (size.initial > budget.bytes) {
          problems.push(`${pkg.name}: ${scenario} is ${size.initial} B gzipped, over its budget of ${budget.bytes} B`)
        }
        for (const module of budget.forbidden ?? []) {
          if (size.external.includes(module)) problems.push(`${pkg.name}: ${scenario} imports ${module} up front`)
        }
      }
    }

    if (problems.length > 0) return yield* CheckFailed.make({ check: "bundle-size", problems })

    yield* Console.log("bundle-size: ok")
  },
  Effect.catchTags({
    PlatformError: (cause) => SetupError.make({ message: String(cause) }),
    SchemaError: (cause) => SetupError.make({ message: String(cause) })
  })
)

/** `bundle-size`: bundles each package's `bundle/budgets.json` scenarios from its build and checks their sizes. */
export const bundleSize = Command.make("bundle-size").pipe(
  Command.withDescription("Bundle each budgeted scenario from the build and fail when one outgrows its budget"),
  Command.withHandler(() => run())
)
