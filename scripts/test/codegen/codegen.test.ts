import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Path } from "effect"

import { barrelPackages } from "../../commands/codegen.ts"

describe("barrelPackages", () => {
  it.effect("lists every package with a barrel, so one codegen run covers them all", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "codegen-" })
      for (const file of ["packages/sdk/src/index.ts", "packages/contracts/src/index.ts", "packages/empty/README.md"]) {
        yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true })
        yield* fs.writeFileString(path.join(root, file), "")
      }

      assert.deepStrictEqual(barrelPackages(root), ["packages/contracts", "packages/sdk"])
    }).pipe(Effect.provide(NodeServices.layer)))
})
