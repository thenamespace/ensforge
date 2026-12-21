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
// `slots` caps the devnets a declaration with several chains starts at once. The ENS declarations are
// `@ensforge/testing`'s; the sdk's `Captured` is its own.
const ensDevnet = path.join(import.meta.dirname, "packages/testing/src/EnsDevnet.ts")
const chain = (
  pkg: "sdk" | "testing",
  name: string,
  declaration: string,
  include: ReadonlyArray<string>,
  groupOrder: number,
  options: { readonly slots?: number; readonly config?: string } = {}
) =>
  project(`@ensforge/${pkg}/${name}`, `packages/${pkg}`, {
    plugins: [devnet({ config: options.config ?? ensDevnet, export: declaration, slots: options.slots })],
    test: { include: [...include], sequence: { groupOrder } }
  })

// React renders in jsdom, in an `act` environment (`actEnvironment.ts`). `act` is global, so a file's tests run one
// after another: overlapping `act` scopes drop each other's renders.
const react = { environment: "jsdom", setupFiles: ["./test/actEnvironment.ts"], sequence: { concurrent: false } }

// Tests on another declaration than Mainnet name it in their suffix.
const declared = [
  "**/*.v1.chain.test.ts",
  "**/*.sepolia.chain.test.ts",
  "**/*.l2.chain.test.ts",
  "**/*.captured.chain.test.ts"
]

// The fuzz lane draws a random seed here, before the workers start, so that every file runs with the one seed printed.
if (process.env["ENSFORGE_FUZZ"] === "on" && process.env["ENSFORGE_FUZZ_SEED"] === "random") {
  process.env["ENSFORGE_FUZZ_SEED"] = String(1 + Math.floor(Math.random() * (2 ** 31 - 1)))
  console.info(`ENSFORGE_FUZZ_SEED=${process.env["ENSFORGE_FUZZ_SEED"]}`)
}

export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      project("scripts", "scripts"),
      project("@ensforge/contracts", "packages/contracts", { test: { include: ["test/unit/**/*.test.ts"] } }),
      project("@ensforge/sdk", "packages/sdk", { test: { include: ["test/unit/**/*.test.ts"] } }),
      // Chain tests run on the owner's devnet. The plugin starts one devnet per worker (a slot), so a slot runs one
      // test at a time; tests that write revert it with `DevnetTest.isolated`.
      mergeConfig(chain("sdk", "devnet", "Mainnet", ["test/chain/**/*.chain.test.ts"], 1), {
        test: { exclude: declared }
      }),
      chain("sdk", "devnet-v1", "V1Live", ["test/chain/**/*.v1.chain.test.ts"], 2),
      chain("sdk", "devnet-sepolia", "Sepolia", ["test/chain/**/*.sepolia.chain.test.ts"], 3),
      chain("sdk", "devnet-l2", "L2", ["test/chain/**/*.l2.chain.test.ts"], 4, { slots: 2 }),
      chain("sdk", "devnet-captured", "Captured", ["test/chain/**/*.captured.chain.test.ts"], 5, {
        slots: 1,
        config: "./test/devnet/index.ts"
      }),
      mergeConfig(chain("testing", "devnet", "Mainnet", ["test/chain/**/*.chain.test.ts"], 6), {
        test: { exclude: declared }
      }),
      chain("testing", "devnet-v1", "V1Live", ["test/chain/**/*.v1.chain.test.ts"], 7),
      chain("testing", "devnet-sepolia", "Sepolia", ["test/chain/**/*.sepolia.chain.test.ts"], 8),
      chain("testing", "devnet-l2", "L2", ["test/chain/**/*.l2.chain.test.ts"], 9, { slots: 2 }),
      project("@ensforge/react", "packages/react", { test: { ...react, include: ["test/unit/**/*.test.{ts,tsx}"] } }),
      // React's chain tests run on the Mainnet declaration too. Devnet keys its module cache (`.devnet/cache` in the
      // working directory) by the declaration's content, so these slots start from the state the sdk's projects built.
      project("@ensforge/react/devnet", "packages/react", {
        plugins: [devnet({ config: ensDevnet, export: "Mainnet" })],
        test: {
          ...react,
          include: ["test/chain/**/*.chain.test.tsx"],
          sequence: { ...react.sequence, groupOrder: 10 }
        }
      }),
      // The AI docs' examples run on the Mainnet devnet, so every example a package ships is known to work.
      project("@ensforge/ai-docs/devnet", "ai-docs", {
        plugins: [devnet({ config: ensDevnet, export: "Mainnet" })],
        test: { include: ["test/**/*.chain.test.ts"], sequence: { groupOrder: 12 } }
      }),
      // The fuzz lane runs on the Mainnet devnet with a budget from the environment. Only `pnpm test:fuzz` sets
      // `ENSFORGE_FUZZ`, so `pnpm test` and CI's Unit and Chain jobs never see the project.
      ...(process.env["ENSFORGE_FUZZ"] === "on"
        ? [chain("sdk", "fuzz", "Mainnet", ["test/fuzz/**/*.fuzz.test.ts"], 11, { slots: 2 })]
        : [])
    ]
  }
})
