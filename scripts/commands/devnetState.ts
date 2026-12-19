import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"

import { differingFiles } from "../devnetState/determinism.ts"
import { CheckFailed, SetupError } from "../errors.ts"
import { Tools } from "../services/Tools.ts"

const config = "packages/sdk/test/devnet/index.ts"

// The declarations whose setup modules the chain test projects run. `Captured` starts from committed state files, and
// `CaptureSources` forks live networks for `devnet-capture`.
const declarations = ["Mainnet", "V1Live", "Sepolia", "L2"] as const

const build = Effect.fn("devnetState.build")(function*(mode: ReadonlyArray<string>, out?: string) {
  const tools = yield* Tools

  for (const [index, declaration] of declarations.entries()) {
    // `--force` deletes the whole cache directory, so only the first build passes it: the later ones add their layers
    // to it and reuse the ones they share.
    const flags = mode.includes("--force") && index > 0 ? [] : mode
    yield* tools.run(
      "pnpm",
      [
        "exec",
        "devnet",
        "state",
        "build",
        config,
        "--export",
        declaration,
        ...flags,
        ...(out === undefined ? [] : ["--out", out])
      ],
      { inherit: true }
    )
  }
})

// Builds every layer twice from nothing, in two fresh directories, and fails on any file whose bytes differ: a layer
// that depends on the clock, the machine or the run would make the cache key lie.
const determinism = Effect.fn("devnetState.determinism")(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "ensforge-devnet-state-" })
  const [a, b] = [path.join(root, "a"), path.join(root, "b")]

  yield* build([], a)
  yield* build([], b)

  const differing = yield* differingFiles(a, b)
  if (differing.length > 0) return yield* CheckFailed.make({ check: "devnet-state --determinism", problems: differing })

  const layers = yield* fs.readDirectory(a)
  yield* Console.log(`devnet-state --determinism: two builds match (${layers.length} layers)`)
}, Effect.scoped)

/**
 * `devnet-state [--check | --force | --determinism]`: builds the cached state of every chain test declaration in
 * `.devnet/cache`, where the Vitest plugin reads it.
 */
export const devnetState = Command.make(
  "devnet-state",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Build nothing; fail when a layer is missing or stale")
    ),
    force: Flag.Boolean("force").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Delete the cache first, so it holds only the current layers")
    ),
    determinism: Flag.Boolean("determinism").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Build every layer twice into fresh directories and fail when their files differ")
    )
  },
  ({ check, determinism: twice, force }) =>
    Effect.gen(function*() {
      if ([check, force, twice].filter(Boolean).length > 1) {
        return yield* SetupError.make({ message: "--check, --force and --determinism exclude each other" })
      }

      return yield* twice ? determinism() : build(check ? ["--check"] : force ? ["--force"] : [])
    })
).pipe(Command.withDescription("Build or check the cached state of the ENS devnet declarations"))
