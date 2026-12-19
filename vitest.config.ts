import { devnet } from "devnet/vitest/plugin"
import * as path from "node:path"
import { defineConfig, mergeConfig, type ViteUserConfig } from "vitest/config"

export const exclude = [
  "**/.*/**",
  "**/node_modules/**",
  "**/dist/**",
  "**/legacy/**",
  "**/benchmark/**",
  "**/typetest/**",
  "**/typeperf/**",
  "**/coverage/**",
  "**/test/fixtures/**",
  "**/*.d.ts",
  "**/*.config.*",
  "**/vitest.*"
]

const shared: ViteUserConfig = {
  // Tests load internal modules through the path aliases in tsconfig.tests.json, as in Effect.
  resolve: {
    tsconfigPaths: true
  },
  server: {
    watch: {
      ignored: exclude
    }
  },
  test: {
    exclude,
    passWithNoTests: true,
    testTimeout: 10_000,
    setupFiles: [path.join(import.meta.dirname, "vitest.setup.ts")],
    sequence: {
      concurrent: true
    },
    include: ["test/**/*.test.{ts,tsx}"]
  }
}

// `mergeConfig` concatenates arrays, so a project's own `include` replaces the shared one afterwards, as in Effect.
const project = (name: string, directory: string, config: ViteUserConfig = {}) => {
  const merged = mergeConfig(shared, mergeConfig({ root: directory, test: { name } }, config))
  if (config.test?.include !== undefined) merged.test!.include = [...config.test.include]
  return merged
}

// A chain test project: one devnet declaration, the tests named for it, and a group of its own. The plugin binds a
// project to one declaration and sizes a group's workers to the machine, so the groups run one after another.
// `slots` caps the devnets a declaration with several chains starts at once.
const chain = (
  name: string,
  declaration: string,
  include: ReadonlyArray<string>,
  groupOrder: number,
  slots?: number
) =>
  project(`@ensforge/sdk/${name}`, "packages/sdk", {
    plugins: [devnet({ config: "./test/devnet/index.ts", export: declaration, slots })],
    test: { include: [...include], sequence: { groupOrder } }
  })

// Tests on another declaration than Mainnet name it in their suffix.
const declared = [
  "**/*.v1.chain.test.ts",
  "**/*.sepolia.chain.test.ts",
  "**/*.l2.chain.test.ts",
  "**/*.captured.chain.test.ts"
]

export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      project("scripts", "scripts"),
      project("@ensforge/contracts", "packages/contracts", { test: { include: ["test/unit/**/*.test.ts"] } }),
      project("@ensforge/sdk", "packages/sdk", { test: { include: ["test/unit/**/*.test.ts"] } }),
      // Chain tests run on the owner's devnet. The plugin starts one devnet per worker (a slot), so a slot runs one
      // test at a time; tests that write revert it with `DevnetTest.isolated`.
      mergeConfig(chain("devnet", "Mainnet", ["test/chain/**/*.chain.test.ts"], 1), { test: { exclude: declared } }),
      chain("devnet-v1", "V1Live", ["test/chain/**/*.v1.chain.test.ts"], 2),
      chain("devnet-sepolia", "Sepolia", ["test/chain/**/*.sepolia.chain.test.ts"], 3),
      chain("devnet-l2", "L2", ["test/chain/**/*.l2.chain.test.ts"], 4, 2),
      chain("devnet-captured", "Captured", ["test/chain/**/*.captured.chain.test.ts"], 5, 1)
    ]
  }
})
