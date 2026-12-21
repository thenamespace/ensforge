import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"

import { writeFormatted } from "../codegen/formatted.ts"
import { CheckFailed, SetupError } from "../errors.ts"
import { deriveArtifacts, type DeriveOptions } from "./derive.ts"

/**
 * Derives every artifact into `options.artifacts`, formatted with dprint, and removes artifacts no source produces.
 * With `check`, writes nothing and fails naming each stale or extra file.
 */
export const refreshArtifacts = Effect.fn("devnetArtifacts.refresh")(
  function*(options: DeriveOptions & { readonly check: boolean }) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    const derived = yield* deriveArtifacts(options)
    const outputs = new Map(
      [...derived].map(([name, artifact]) => [path.join(options.artifacts, `${name}.json`), JSON.stringify(artifact)])
    )

    const existing = (yield* fs.exists(options.artifacts))
      ? (yield* fs.readDirectory(options.artifacts, { recursive: true }))
        .filter((file) => file.endsWith(".json"))
        .map((file) => path.join(options.artifacts, file))
      : []
    const extra = existing.filter((file) => !outputs.has(file))
    if (options.check && extra.length > 0) {
      return yield* CheckFailed.make({
        check: "devnet-artifacts --check",
        problems: [
          ...extra.map((file) => `${file}: no source produces it`),
          "run `node scripts/bin.ts devnet-artifacts`"
        ]
      })
    }
    for (const file of extra) yield* fs.remove(file)

    yield* writeFormatted({
      name: "devnet-artifacts",
      outputs,
      check: options.check,
      fix: "run `node scripts/bin.ts devnet-artifacts` and commit the result"
    })
  },
  Effect.catchTag("PlatformError", (cause) => SetupError.make({ message: String(cause) }))
)
