import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"

import { Tools } from "../services/Tools.ts"

// The `@ensforge/testing` declarations whose setup modules the chain test projects run. The sdk's `Captured` starts from
// committed state files, and `CaptureSources` forks live networks for `devnet-capture`.
const declarations = ["Mainnet", "V1Live", "Sepolia", "L2"]

/**
 * `devnet-state [--check | --force | --determinism]`: builds the cached state of every chain test declaration in
 * `.devnet/cache`, where the Vitest plugin reads it, in one `devnet state build` run.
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
  (flags) =>
    Tools.use((tools) =>
      tools.run(
        "pnpm",
        [
          "exec",
          "devnet",
          "state",
          "build",
          "packages/testing/src/EnsDevnet.ts",
          "--export",
          declarations.join(","),
          ...Object.entries(flags).flatMap(([flag, on]) => on ? [`--${flag}`] : [])
        ],
        { inherit: true }
      )
    )
).pipe(Command.withDescription("Build or check the cached state of the ENS devnet declarations"))
