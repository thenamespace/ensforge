import * as Arr from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"

import { CheckFailed, SetupError } from "../errors.ts"

/** What a package's `files` must list for the copies to be published, as in Effect's `copy-ai-docs`. */
export const packageFiles = ["AGENTS.md", "CLAUDE.md", "ai-docs/**/*"] as const

// What a package ships of `ai-docs/`: the guides and examples, the API reference when it was generated, and the
// README. The workspace files (package.json, tsconfig.json, the example runner) stay behind.
const shipped = ["README.md", "src", "reference"] as const

const Manifest = Schema.fromJsonString(
  Schema.Struct({ name: Schema.String, files: Schema.optionalKey(Schema.Array(Schema.String)) })
)

/**
 * Copies `root/ai-docs/LLMS.md` to package `dir` as `AGENTS.md` and `CLAUDE.md`, and the shipped part of
 * `root/ai-docs` to `dir/ai-docs`, replacing an earlier copy. Fails when the package's `files` lacks one of
 * `packageFiles`, as the copies would not be published.
 */
export const copyAiDocs = Effect.fn("copyAiDocs")(
  function*(options: { readonly root: string; readonly dir: string }) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    const dir = path.resolve(options.root, options.dir)
    const manifest = yield* fs.readFileString(path.join(dir, "package.json")).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Manifest))
    )
    const missing = Arr.filter(packageFiles, (file) => !(manifest.files ?? []).includes(file))
    if (missing.length > 0) {
      return yield* CheckFailed.make({
        check: "copy-ai-docs",
        problems: Arr.map(missing, (file) => `${path.join(dir, "package.json")}: \`files\` must list ${file}`)
      })
    }

    const aiDocs = path.join(options.root, "ai-docs")
    const llms = path.join(aiDocs, "LLMS.md")
    yield* fs.copyFile(llms, path.join(dir, "AGENTS.md"))
    yield* fs.copyFile(llms, path.join(dir, "CLAUDE.md"))

    const target = path.join(dir, "ai-docs")
    yield* fs.remove(target, { recursive: true, force: true })
    yield* fs.makeDirectory(target, { recursive: true })
    for (const entry of shipped) {
      const source = path.join(aiDocs, entry)
      if (yield* fs.exists(source)) yield* fs.copy(source, path.join(target, entry))
    }

    return yield* Console.log(`copy-ai-docs: ${manifest.name}`)
  },
  Effect.catchTags({
    PlatformError: (cause) => SetupError.make({ message: String(cause) }),
    SchemaError: (cause) => SetupError.make({ message: String(cause) })
  })
)
