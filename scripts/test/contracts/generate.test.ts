import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Array, Effect, FileSystem, Layer, Path, String } from "effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"

import { Upstream } from "../../contracts/fetch.ts"
import { generateAbis, type GenerateOptions } from "../../contracts/generate.ts"
import { repositories } from "../../contracts/sources.ts"
import { Tools } from "../../services/Tools.ts"

const owner = { type: "function", name: "owner", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" }
const unauthorised = { type: "error", name: "Unauthorised", inputs: [] }

const entries: GenerateOptions["entries"] = {
  "v1/registry": {
    summary: "The registry.",
    source: { kind: "records", records: ["ens-contracts:deployments/mainnet/ENSRegistry.json"] }
  },
  "v1/interfaces/owned": {
    summary: "The owner getter.",
    source: { kind: "pick", from: "v1/registry", names: ["owner"] }
  },
  "shared/errors": { summary: "Every error.", source: { kind: "union", type: "error", extra: "shared/extraErrors" } }
}

const groups = { v1: "ENSv1 ABIs.", "v1/interfaces": "ENSv1 interfaces.", shared: "Shared ABIs." }

// A temporary repository: a pre-filled fetch cache, so nothing is fetched, and the carried extras.
const fixture = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "contracts-generate-" })

  const files = {
    [`cache/ens-contracts/${repositories["ens-contracts"].commit}/deployments/mainnet/ENSRegistry.json`]: {
      abi: [owner]
    },
    "carried/shared/extraErrors.json": [unauthorised]
  }
  for (const [file, content] of Object.entries(files)) {
    yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true })
    yield* fs.writeFileString(path.join(root, file), JSON.stringify(content))
  }

  return { root, out: path.join(root, "abis"), cache: path.join(root, "cache") }
})

const generate = (root: { readonly out: string; readonly cache: string; readonly root: string }, check: boolean) =>
  generateAbis({ check, out: root.out, carried: `${root.root}/carried`, entries, groups }).pipe(
    Effect.provide(Upstream.layer(root.cache))
  )

// The problems a failed run reports, or the failure itself when it is not a check.
const problems = <A, R>(effect: Effect.Effect<A, { readonly _tag: string }, R>) =>
  Effect.flip(effect).pipe(
    Effect.map((error) =>
      Array.join("problems" in error ? (error.problems as ReadonlyArray<string>) : [`${error._tag}`], "\n")
    )
  )

const layer = Layer.mergeAll(
  NodeServices.layer,
  FetchHttpClient.layer,
  Tools.layer.pipe(Layer.provide(NodeServices.layer))
)

describe("generateAbis", () => {
  it.effect("renders each entry and group module, then passes its own check", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const paths = yield* fixture

      yield* generate(paths, false)
      yield* generate(paths, true)

      const files = Array.sort(yield* fs.readDirectory(paths.out, { recursive: true }), String.Order)
      assert.deepStrictEqual(files, [
        "shared",
        "shared.ts",
        "shared/errors.ts",
        "v1",
        "v1.ts",
        "v1/interfaces",
        "v1/interfaces/owned.ts",
        "v1/registry.ts",
        "v1Interfaces.ts"
      ])
      const v1 = yield* fs.readFileString(`${paths.out}/v1.ts`)
      assert.include(v1, "export * from \"./v1/registry.ts\"")
      assert.include(v1, "export * as interfaces from \"./v1Interfaces.ts\"")
      assert.include(yield* fs.readFileString(`${paths.out}/shared/errors.ts`), "name: \"Unauthorised\"")
    }).pipe(Effect.provide(layer)))

  it.effect("fails the check on a stale file and on a file no entry generates, and a run removes the extra", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const paths = yield* fixture
      yield* generate(paths, false)
      yield* fs.writeFileString(`${paths.out}/v1/registry.ts`, "export const registry = []\n")
      yield* fs.writeFileString(`${paths.out}/v1/removed.ts`, "export const removed = []\n")

      const extra = yield* problems(generate(paths, true))
      yield* fs.remove(`${paths.out}/v1/removed.ts`)
      const stale = yield* problems(generate(paths, true))
      yield* fs.writeFileString(`${paths.out}/v1/removed.ts`, "export const removed = []\n")
      yield* generate(paths, false)

      assert.include(extra, "v1/removed.ts: no entry generates it")
      assert.include(stale, "v1/registry.ts")
      assert.isFalse(yield* fs.exists(`${paths.out}/v1/removed.ts`))
      yield* generate(paths, true)
    }).pipe(Effect.provide(layer)))

  it.effect("fails when a pick names an item its source lacks", () =>
    Effect.gen(function*() {
      const paths = yield* fixture
      const error = yield* problems(
        generateAbis({
          check: false,
          out: paths.out,
          carried: `${paths.root}/carried`,
          entries: {
            ...entries,
            "v1/interfaces/owned": {
              ...entries["v1/interfaces/owned"]!,
              source: { kind: "pick", from: "v1/registry", names: ["resolver"] }
            }
          },
          groups
        }).pipe(Effect.provide(Upstream.layer(paths.cache)))
      )

      assert.include(error, "v1/interfaces/owned: v1/registry has no resolver")
    }).pipe(Effect.provide(layer)))
})
