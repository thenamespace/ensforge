import { devnet } from "devnet/vitest/plugin"
import * as path from "node:path"
import { defineConfig } from "vitest/config"

import { exclude } from "./vitest.config.ts"

// The services lane: bigname in Docker, indexing the `Indexed` devnet. Its own config keeps it out of `pnpm test`.
// Indexers cannot follow `evm_revert`, so nothing reverts (`isolation: "none"`), and one slot runs the files one after
// another, each with its own stack. `pnpm test:services` sets `DEVNET_CACHE=off`: a cached layer has no block history,
// and bigname indexes the events the setup emitted.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    devnet({
      config: "./test/services/devnet.ts",
      export: "Indexed",
      slots: 1,
      isolation: "none",
      startupTimeout: 600_000
    })
  ],
  test: {
    name: "@ensforge/sdk/services",
    root: "packages/sdk",
    include: ["test/services/**/*.services.test.ts"],
    exclude,
    setupFiles: [path.join(import.meta.dirname, "vitest.setup.ts")],
    // Each file's `Bigname.layer` has its own timeout: a cold run builds bigname's image there.
    testTimeout: 10_000
  }
})
