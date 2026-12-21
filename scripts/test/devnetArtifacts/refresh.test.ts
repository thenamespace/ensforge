import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Option, Path } from "effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"

import { Upstream } from "../../contracts/fetch.ts"
import { repositories } from "../../contracts/sources.ts"
import { refreshArtifacts } from "../../devnetArtifacts/refresh.ts"
import type { Source } from "../../devnetArtifacts/Source.ts"
import { Tools } from "../../services/Tools.ts"

const owner = { type: "function", name: "owner", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" }

const sources: { readonly [name: string]: Source } = {
  "v1/ENSRegistry": { kind: "deployment", repository: "ens-contracts", file: "deployments/mainnet/ENSRegistry.json" },
  "legacy/ENSRegistryOld": {
    kind: "runtime",
    address: "0x314159265dd8dbb310642f98f50c066173c1259b",
    abi: "v1/ENSRegistry"
  }
}

// A temporary repository: a pre-filled fetch cache, so nothing is fetched, and the committed runtime code.
const fixture = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "devnet-artifacts-" })

  const files = {
    [`cache/ens-contracts/${repositories["ens-contracts"].commit}/deployments/mainnet/ENSRegistry.json`]: {
      abi: [owner],
      bytecode: "0x6000"
    },
    [`cache/ens-contracts/${repositories["ens-contracts"].commit}/deployments/mainnet/Unbuilt.json`]: { abi: [owner] },
    "artifacts/legacy/ENSRegistryOld.json": {
      abi: [],
      bytecode: "0x60016001",
      source: sources["legacy/ENSRegistryOld"]
    }
  }
  for (const [file, content] of Object.entries(files)) {
    yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true })
    yield* fs.writeFileString(path.join(root, file), JSON.stringify(content))
  }

  const refresh = (options: { readonly check: boolean; readonly sources?: { readonly [name: string]: Source } }) =>
    refreshArtifacts({
      check: options.check,
      sources: options.sources ?? sources,
      contracts: path.join(root, "contracts"),
      artifacts: path.join(root, "artifacts"),
      mainnetRpcUrl: Option.none()
    }).pipe(Effect.provide(Upstream.layer(path.join(root, "cache"))))

  return { artifacts: path.join(root, "artifacts"), refresh }
})

// The message of a failed run: its problems for a check, else the setup error.
const failure = <A, R>(effect: Effect.Effect<A, { readonly _tag: string }, R>) =>
  Effect.flip(effect).pipe(
    Effect.map((error) =>
      "problems" in error
        ? (error.problems as ReadonlyArray<string>).join("\n")
        : String((error as { message?: unknown }).message)
    )
  )

const layer = Layer.mergeAll(
  NodeServices.layer,
  FetchHttpClient.layer,
  Tools.layer.pipe(Layer.provide(NodeServices.layer))
)

describe("refreshArtifacts", () => {
  it.effect("keeps the committed code of a runtime artifact without an RPC URL, with its named ABI", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { artifacts, refresh } = yield* fixture

      yield* refresh({ check: false })
      yield* refresh({ check: true })

      const old = JSON.parse(yield* fs.readFileString(`${artifacts}/legacy/ENSRegistryOld.json`))
      assert.strictEqual(old.bytecode, "0x60016001")
      assert.deepStrictEqual(old.abi, [owner])
      const registry = JSON.parse(yield* fs.readFileString(`${artifacts}/v1/ENSRegistry.json`))
      assert.strictEqual(registry.source.commit, repositories["ens-contracts"].commit)
    }).pipe(Effect.provide(layer)))

  it.effect("asks for the mainnet RPC URL when a runtime artifact is not committed", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { artifacts, refresh } = yield* fixture
      yield* fs.remove(`${artifacts}/legacy/ENSRegistryOld.json`)

      const message = yield* failure(refresh({ check: false }))

      assert.include(message, "legacy/ENSRegistryOld: not committed; set ENSFORGE_MAINNET_RPC_URL")
    }).pipe(Effect.provide(layer)))

  it.effect("fails on a deployment record without bytecode", () =>
    Effect.gen(function*() {
      const { refresh } = yield* fixture

      const message = yield* failure(refresh({
        check: false,
        sources: {
          "v1/Unbuilt": { kind: "deployment", repository: "ens-contracts", file: "deployments/mainnet/Unbuilt.json" }
        }
      }))

      assert.include(message, "v1/Unbuilt: deployments/mainnet/Unbuilt.json has no bytecode")
    }).pipe(Effect.provide(layer)))

  it.effect("fails the check on an artifact no source produces, and a run removes it", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { artifacts, refresh } = yield* fixture
      yield* refresh({ check: false })
      yield* fs.writeFileString(`${artifacts}/v1/Removed.json`, "{}")

      const message = yield* failure(refresh({ check: true }))
      yield* refresh({ check: false })

      assert.include(message, "v1/Removed.json: no source produces it")
      assert.isFalse(yield* fs.exists(`${artifacts}/v1/Removed.json`))
    }).pipe(Effect.provide(layer)))
})
