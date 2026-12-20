import * as path from "node:path"
import { defineConfig, mergeConfig, type ViteUserConfig } from "vitest/config"

import config from "./vitest.config.ts"

// Stryker runs the tests in a copy of the repository that links the original `node_modules`, whose workspace links
// lead back to the original, unmutated sources. These aliases send every `@ensforge/*` import, from tests and
// sources alike, to the copy's sources, so a package's mutants are seen by the packages that import it.
const packages = path.join(import.meta.dirname, "packages")
const alias = [
  { find: /^@ensforge\/sdk\/test\/devnet$/u, replacement: `${packages}/sdk/test/devnet/index.ts` },
  { find: /^@ensforge\/sdk\/test\/devnet\/([\w/]+)$/u, replacement: `${packages}/sdk/test/devnet/$1.ts` },
  { find: /^@ensforge\/sdk\/effect$/u, replacement: `${packages}/sdk/src/effect/index.ts` },
  { find: /^@ensforge\/(contracts|sdk|react)$/u, replacement: `${packages}/$1/src/index.ts` },
  { find: /^@ensforge\/(contracts|sdk|react)\/([\w/]+)$/u, replacement: `${packages}/$1/src/$2.ts` }
]

// `node scripts/bin.ts mutation` hands this config to Stryker: the projects of `vitest.config.ts`, with the aliases.
// Stryker counts a failed test as a killed mutant, so a chain test that times out on a busy machine would inflate the
// score: tests get 30 s here, and Stryker's own `timeoutMS` still catches mutants that loop.
export default defineConfig({
  test: {
    ...config.test,
    testTimeout: 30_000,
    projects: (config.test?.projects ?? []).map((project) =>
      mergeConfig(project as ViteUserConfig, { resolve: { alias }, test: { testTimeout: 30_000 } })
    )
  }
})
