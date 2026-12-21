import { Console, Effect, FileSystem, Schema } from "effect"
import { Command } from "effect/cli"

import { CheckFailed, SetupError } from "../errors.ts"
import { publishablePackages } from "../publishable.ts"
import { Tools } from "../services/Tools.ts"

const Packed = Schema.fromJsonString(
  Schema.Struct({ filename: Schema.String, files: Schema.Array(Schema.Struct({ path: Schema.String })) })
)

// The AI docs the build copies into every package (`copy-ai-docs`): the guide index and the guides it links to.
const aiDocs = ["AGENTS.md", "CLAUDE.md", "ai-docs/README.md", "ai-docs/src/index.md"]

/**
 * Packs every publishable package as npm would (publishConfig applied) and checks each tarball with
 * publint and attw, and checks that it ships the AI docs. Run after `pnpm build`; the release runs the fuller
 * `release check`.
 */
const run = Effect.fn("packCheck")(
  function*() {
    const fs = yield* FileSystem.FileSystem
    const tools = yield* Tools
    const out = yield* fs.makeTempDirectoryScoped({ prefix: "pack-check-" })

    for (const pkg of yield* publishablePackages(process.cwd())) {
      const packed = yield* tools.run("pnpm", ["pack", "--json", "--pack-destination", out], { cwd: pkg.dir }).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(Packed))
      )
      const missing = aiDocs.filter((file) => !packed.files.some((packedFile) => packedFile.path === file))
      if (missing.length > 0) {
        return yield* CheckFailed.make({
          check: "pack-check",
          problems: missing.map((file) => `${pkg.name}: the tarball lacks ${file} (run \`pnpm build\`)`)
        })
      }
      yield* tools.run("pnpm", ["exec", "publint", "run", packed.filename, "--strict"])
      yield* tools.run("pnpm", ["exec", "attw", packed.filename, "--profile", "esm-only", "--format", "ascii"])
      yield* Console.log(`ok    ${pkg.name}`)
    }
    yield* Console.log("pack-check: ok")
  },
  Effect.scoped,
  Effect.catchTags({
    PlatformError: (cause) => SetupError.make({ message: String(cause) }),
    SchemaError: (cause) => SetupError.make({ message: String(cause) })
  })
)

export const packCheck = Command.make("pack-check").pipe(
  Command.withDescription("Pack each publishable package and check it with publint and attw, and for its AI docs"),
  Command.withHandler(() => run())
)
