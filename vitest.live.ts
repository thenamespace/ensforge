import * as path from "node:path"
import { loadEnv } from "vite"
import { defineConfig } from "vitest/config"

import { exclude } from "./vitest.config.ts"

// The live lane: the sdk against the real Sepolia and Base Sepolia deployments, signing with accounts derived from a
// burner key. It reads `.env.local` (`.env.example` lists the names) and is never part of `pnpm check` or CI. Run one
// `pnpm test:live` at a time: each run's global setup tops accounts up from the burner's one nonce.
Object.assign(process.env, loadEnv("", import.meta.dirname, "ENSFORGE_"))

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { tsconfigPaths: true },
        test: {
          exclude,
          name: "@ensforge/sdk/live",
          root: "packages/sdk",
          include: ["test/live/**/*.live.test.ts"],
          setupFiles: [path.join(import.meta.dirname, "vitest.setup.ts")],
          globalSetup: ["./test/live/live.setup.ts"],
          // Each file signs with its own accounts, so files run in parallel; a file's tests build on each other, so
          // they run in order. A registration alone waits a minute of chain time between its commit and reveal.
          sequence: { concurrent: false },
          testTimeout: 300_000,
          hookTimeout: 600_000
        }
      }
    ]
  }
})
