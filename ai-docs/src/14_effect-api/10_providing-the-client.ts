/**
 * @title Providing the client with a layer
 *
 * Every function of `@ensforge/sdk/effect` needs the `Ensforge` service.
 * Build it with `Ensforge.layer` at the application's entry point and provide
 * it once.
 */
import { Ensforge } from "@ensforge/sdk/effect"
import { Config, Effect, Layer, Option } from "effect"
import { http } from "viem"
import { mainnet } from "viem/chains"

// The layer reads the RPC URL with Effect's `Config`. Building it fails with
// ensforge's `ConfigError` when a client option is wrong, such as a chain
// without an ENS deployment.
export const EnsforgeLive = Layer.unwrap(
  Effect.gen(function*() {
    const rpcUrl = yield* Config.option(Config.String("MAINNET_RPC_URL"))

    return Ensforge.layer({
      chain: mainnet,
      // Without a URL, viem uses the chain's public RPC, which is rate limited.
      transports: { [mainnet.id]: http(Option.getOrUndefined(rpcUrl)) }
    })
  })
)

export const program = () =>
  Effect.gen(function*() {
    // The service's value is the same client the Promise API takes.
    const ens = yield* Ensforge.Ensforge

    return ens.deployment.name
  }).pipe(
    // Provide the layer once, at the edge, then run.
    Effect.provide(EnsforgeLive),
    Effect.runPromise
  )
