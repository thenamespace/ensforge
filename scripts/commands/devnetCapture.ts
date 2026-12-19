import * as Command from "effect/cli/Command"
import * as Config from "effect/Config"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { mainnet, sepolia } from "viem/chains"

import { record } from "../devnetCapture/record.ts"
import { SetupError } from "../errors.ts"
import { Tools } from "../services/Tools.ts"

const sdk = "packages/sdk"
const networks = [
  { name: "mainnet", chain: mainnet, env: "ENSFORGE_MAINNET_RPC_URL" },
  { name: "sepolia", chain: sepolia, env: "ENSFORGE_SEPOLIA_RPC_URL" }
] as const

const Names = Schema.Struct({ names: Schema.Array(Schema.String) })
const LayerManifest = Schema.Struct({
  modules: Schema.Struct({ layer: Schema.Struct({ chain: Schema.String }) })
})

/**
 * `devnet-capture`: records the `Captured` resolutions on mainnet and Sepolia at their finalized blocks, then copies
 * what they read into the committed state files `Captured` starts from. Reads `ENSFORGE_MAINNET_RPC_URL` and
 * `ENSFORGE_SEPOLIA_RPC_URL`; neither reaches a file or the output.
 */
export const devnetCapture = Command.make("devnet-capture", {}, () =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const tools = yield* Tools

    const recordings: Array<string> = []
    for (const network of networks) {
      const url = yield* Config.Redacted(network.env).pipe(
        Effect.map(Redacted.value),
        Effect.mapError(() => SetupError.make({ message: `${network.env} is not set` }))
      )
      const file = path.join(sdk, "test/fixtures/gateways", `${network.name}.json`)
      const { names } = yield* fs.readFileString(file).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Names))),
        Effect.mapError((cause) => SetupError.make({ message: `${file} has no names: ${cause}` }))
      )

      const recording = yield* record({ chain: network.chain, url, names })
      yield* fs.writeFileString(file, `${JSON.stringify(recording, null, 2)}\n`)
      yield* Console.log(
        `${network.name}: block ${recording.blockNumber}, ${recording.calls.length} calls, ${recording.answers.length} gateway answers`
      )
      recordings.push(file)
    }
    yield* tools.run("pnpm", ["exec", "dprint", "fmt", ...recordings])

    // `devnet capture` forks each network at the recorded block and copies what the recorded calls read, then
    // checks every call against the copy. The URLs reach it through the environment, and it redacts them.
    const out = yield* fs.makeTempDirectoryScoped({ prefix: "ensforge-capture-" })
    yield* tools.run(
      "pnpm",
      ["exec", "devnet", "capture", "test/devnet/index.ts", "--export", "CaptureSources", "--out", out],
      { cwd: sdk }
    )

    const captured = path.join(sdk, "test/devnet/captured")
    yield* fs.makeDirectory(captured, { recursive: true })
    for (const layer of yield* fs.readDirectory(out)) {
      const manifest = path.join(out, layer, "layer.state.manifest.json")
      if (!(yield* fs.exists(manifest))) continue

      const { chain } = (yield* fs.readFileString(manifest).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(LayerManifest)))
      )).modules.layer
      yield* fs.copyFile(path.join(out, layer, "layer.state.json.gz"), path.join(captured, `${chain}.state.json.gz`))
      yield* fs.copyFile(manifest, path.join(captured, `${chain}.state.manifest.json`))
      yield* Console.log(`${chain}: wrote ${path.join(captured, `${chain}.state.json.gz`)}`)
    }
  }).pipe(
    Effect.scoped,
    Effect.catchTags({
      PlatformError: (cause) => SetupError.make({ message: String(cause) }),
      SchemaError: (cause) => SetupError.make({ message: String(cause) })
    })
  )).pipe(
    Command.withDescription(
      "Record the Captured devnet's resolutions on mainnet and Sepolia and copy the state they read (needs RPC URLs)"
    )
  )
