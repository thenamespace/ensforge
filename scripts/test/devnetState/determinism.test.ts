import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"

import { differingFiles } from "../../devnetState/determinism.ts"

const writeTree = Effect.fn(function*(files: Record<string, string>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "determinism-" })

  for (const [name, content] of Object.entries(files)) {
    yield* fs.makeDirectory(path.dirname(path.join(dir, name)), { recursive: true })
    yield* fs.writeFileString(path.join(dir, name), content)
  }

  return dir
})

describe("differingFiles", () => {
  it.effect("names nested files whose bytes differ or that only one directory holds", () =>
    Effect.gen(function*() {
      const a = yield* writeTree({ "k1/layer.json": "same", "k2/layer.json": "one", "k3/layer.json": "only a" })
      const b = yield* writeTree({ "k1/layer.json": "same", "k2/layer.json": "two", "k4/layer.json": "only b" })

      assert.deepStrictEqual(yield* differingFiles(a, b), ["k2/layer.json", "k3/layer.json", "k4/layer.json"])
    }).pipe(Effect.provide(NodeServices.layer)))

  it.effect("finds nothing in identical directories", () =>
    Effect.gen(function*() {
      const a = yield* writeTree({ "k1/layer.json": "same" })
      const b = yield* writeTree({ "k1/layer.json": "same" })

      assert.deepStrictEqual(yield* differingFiles(a, b), [])
    }).pipe(Effect.provide(NodeServices.layer)))
})
