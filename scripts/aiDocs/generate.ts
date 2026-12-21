import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"

import { CheckFailed, SetupError } from "../errors.ts"
import { render } from "./guides.ts"

/**
 * Writes `aiDocs/LLMS.md` and every guide's `LLMS.md`, and removes the `LLMS.md` of a folder that is no longer a
 * guide. With `check`, writes nothing and fails naming each file that differs. dprint skips `LLMS.md`, so the files
 * are written as rendered.
 */
export const generate = Effect.fn("generate")(
  function*(options: { readonly aiDocs: string; readonly check: boolean }) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    const outputs = yield* render(options.aiDocs)
    const src = path.join(options.aiDocs, "src")
    const orphans = (yield* fs.glob("**/LLMS.md", { root: src }))
      .map((file) => path.join(src, file))
      .filter((file) => !outputs.has(file))

    const stale: Array<string> = []
    for (const [file, content] of outputs) {
      const actual = (yield* fs.exists(file)) ? yield* fs.readFileString(file) : undefined
      if (actual === content) continue
      if (options.check) stale.push(file)
      else yield* fs.writeFileString(file, content)
    }
    for (const file of orphans) {
      if (options.check) stale.push(`${file} (not a guide)`)
      else yield* fs.remove(file)
    }

    if (stale.length > 0) {
      return yield* CheckFailed.make({
        check: "ai-docs --check",
        problems: [...stale, "run `pnpm ai-docs` and commit the result"]
      })
    }

    return yield* Console.log(`ai-docs: ${options.check ? "up to date" : "wrote"} (${outputs.size} files)`)
  },
  Effect.catchTag("PlatformError", (cause) => SetupError.make({ message: String(cause) }))
)
