import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"

import { measure, publishedExports } from "../../bundleSize/measure.ts"

// A workspace with one package whose published exports point at its build, and whose source exports differ.
const workspace = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "bundle-size-" })
  const dir = path.join(root, "packages/demo")
  const files = {
    "package.json": JSON.stringify({
      name: "@scope/demo",
      exports: { ".": "./src/index.ts" },
      publishConfig: { exports: { ".": "./dist/index.js", "./*": "./dist/*.js", "./internal/*": null } }
    }),
    "dist/index.js": `export const small = () => 1\nexport const large = () => import("./large.js")`,
    "dist/large.js": `export const text = ${JSON.stringify("a large module ".repeat(200))}`,
    "dist/Other.js": `export const other = 2`,
    "dist/Account.js":
      `import { toSmartAccount } from "viem/account-abstraction"\nexport const account = () => toSmartAccount\nexport const chains = () => import("viem/chains")`
  }
  for (const [file, content] of Object.entries(files)) {
    yield* fs.makeDirectory(path.dirname(path.join(dir, file)), { recursive: true })
    yield* fs.writeFileString(path.join(dir, file), content)
  }

  return { root, dir }
})

describe("publishedExports", () => {
  it.effect("resolves subpaths through publishConfig.exports, exact entries before patterns", () =>
    Effect.gen(function*() {
      const path = yield* Path.Path
      const { dir, root } = yield* workspace

      const resolve = (yield* publishedExports(root)).get("@scope/demo")

      assert.deepStrictEqual(
        [resolve?.("."), resolve?.("./Other"), resolve?.("./internal/x")],
        [
          path.join(dir, "dist/index.js"),
          path.join(dir, "dist/Other.js"),
          undefined
        ]
      )
    }).pipe(Effect.provide(NodeServices.layer)))
})

describe("measure", () => {
  it.effect("counts only what loads up front as initial, and a dynamic import as lazy", () =>
    Effect.gen(function*() {
      const { root } = yield* workspace

      const small = yield* measure(root, `import { small } from "@scope/demo"\nexport { small }`)
      const lazy = yield* measure(root, `import { large } from "@scope/demo"\nexport { large }`)

      assert.strictEqual(small.lazy, 0)
      assert.isAbove(lazy.lazy, 0)
      assert.isBelow(small.initial, 100)
    }).pipe(Effect.provide(NodeServices.layer)))

  it.effect("lists the left-out modules the up-front code imports, not those it imports on demand", () =>
    Effect.gen(function*() {
      const { root } = yield* workspace

      const size = yield* measure(root, `export { account, chains } from "@scope/demo/Account"`)

      assert.deepStrictEqual(size.external, ["viem/account-abstraction"])
    }).pipe(Effect.provide(NodeServices.layer)))

  it.effect("fails for an import the package does not publish", () =>
    Effect.gen(function*() {
      const { root } = yield* workspace

      const error = yield* Effect.flip(measure(root, `export * from "@scope/demo/internal/x"`))

      assert.strictEqual(error._tag, "ToolFailed")
    }).pipe(Effect.provide(NodeServices.layer)))
})
