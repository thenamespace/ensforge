import * as Command from "effect/cli/Command"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"

import { SetupError } from "../errors.ts"
import { Model } from "../reference/model.ts"
import { outputs, writeReference } from "../reference/write.ts"
import { Tools } from "../services/Tools.ts"

const modelFile = ".data/jsdocs.json"

/** The web URL of a GitHub remote, from its SSH (`git@github.com:o/r.git`) or HTTPS form. */
export const repositoryUrl = (remote: string): string =>
  Str.trim(remote)
    .replace(/^git@github\.com:/u, "https://github.com/")
    .replace(/\.git$/u, "")

const run = Effect.fn("reference")(
  function*() {
    const fs = yield* FileSystem.FileSystem
    const tools = yield* Tools

    // effect-kit-jsdocs rewrites the model only when its input hash is stale.
    yield* tools.run("pnpm", ["exec", "effect-kit-jsdocs"])
    const model = yield* fs.readFileString(modelFile).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Model)))
    )
    const repository = repositoryUrl(yield* tools.run("git", ["remote", "get-url", "origin"]))

    const summary = yield* writeReference({ root: process.cwd(), model, repository })
    const pages = summary.pages.map(([pkg, count]) => `${pkg} ${count}`).join(", ")
    yield* Console.log(
      `reference: ${pages} pages, ${summary.apis} APIs, in ${outputs.site} and ${outputs.markdown}`
    )
  },
  Effect.catchTags({
    PlatformError: (cause) => SetupError.make({ message: String(cause) }),
    SchemaError: (cause) => SetupError.make({ message: `${modelFile}: ${cause}` })
  })
)

/** `reference`: generates the API reference pages of the docs site and `ai-docs` from the TSDoc model. */
export const reference = Command.make("reference").pipe(
  Command.withDescription(
    "Generate the API reference from TSDoc: MDX in apps/docs/.generated/reference, Markdown in ai-docs/reference"
  ),
  Command.withHandler(() => run())
)
