import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Effect from "effect/Effect"

import { SetupError } from "../errors.ts"
import { Tools } from "../services/Tools.ts"

const config = "packages/sdk/test/devnet/index.ts"

// The declarations whose setup modules the chain test projects run. `Captured` starts from committed state files, and
// `CaptureSources` forks live networks for `devnet-capture`.
const declarations = ["Mainnet", "V1Live", "Sepolia", "L2"] as const

/**
 * `devnet-state [--check] [--force]`: builds the cached state of every chain test declaration in `.devnet/cache`,
 * where the Vitest plugin reads it.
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
    )
  },
  ({ check, force }) =>
    Effect.gen(function*() {
      if (check && force) return yield* SetupError.make({ message: "--check and --force exclude each other" })
      const tools = yield* Tools

      for (const [index, declaration] of declarations.entries()) {
        // `--force` deletes the whole cache directory, so only the first build passes it: the later ones add their
        // layers to it and reuse the ones they share.
        const mode = check ? ["--check"] : force && index === 0 ? ["--force"] : []
        yield* tools.run("pnpm", ["exec", "devnet", "state", "build", config, "--export", declaration, ...mode], {
          inherit: true
        })
      }
    })
).pipe(Command.withDescription("Build or check the cached state of the ENS devnet declarations"))
