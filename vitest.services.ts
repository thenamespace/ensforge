import { devnet } from "devnet/vitest/plugin"
import * as path from "node:path"
import { defineConfig } from "vitest/config"

import { exclude } from "./vitest.config.ts"

// The services lane: bigname in Docker, indexing the `Indexed` devnet. Its own config keeps it out of `pnpm test`.
// Indexers cannot follow `evm_revert`, so nothing reverts (`isolation: "none"`), and one slot runs the files one after
// another, each with its own stack. `pnpm test:services` sets `DEVNET_CACHE=off`: a cached layer has no block history,
// and bigname indexes the events the setup emitted. Each project starts its own devnet, one group after the other.
const indexed = (config: string) =>
  devnet({ config, export: "Indexed", slots: 1, isolation: "none", startupTimeout: 600_000 })

const shared = {
  exclude,
  setupFiles: [path.join(import.meta.dirname, "vitest.setup.ts")],
  // Each file's `Bigname.layer` has its own timeout: a cold run builds bigname's image there.
  testTimeout: 10_000
}

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { tsconfigPaths: true },
        plugins: [indexed("./test/services/devnet.ts")],
        test: {
          ...shared,
          name: "@ensforge/sdk/services",
          root: "packages/sdk",
          include: ["test/services/**/*.services.test.ts"],
          sequence: { groupOrder: 1 }
        }
      },
      // React's services tests render in jsdom, as its chain tests do (`vitest.config.ts`).
      {
        resolve: { tsconfigPaths: true },
        plugins: [indexed("../sdk/test/services/devnet.ts")],
        test: {
          ...shared,
          name: "@ensforge/react/services",
          root: "packages/react",
          include: ["test/services/**/*.services.test.tsx"],
          environment: "./test/chainEnvironment.ts",
          setupFiles: [...shared.setupFiles, "./test/actEnvironment.ts"],
          sequence: { concurrent: false, groupOrder: 2 }
        }
      }
    ]
  }
})
