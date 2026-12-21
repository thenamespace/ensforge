import type { Ensforge as Client } from "@ensforge/sdk"
import { DevnetClient } from "@ensforge/testing"
import { L2, Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import * as Effect from "effect/Effect"
import { http } from "viem"

/**
 * An ensforge client on the Mainnet devnet's L1 that never falls back to a public RPC.
 *
 * @internal
 */
export const mainnetClient = Effect.map(Devnet.chain(Mainnet, "l1"), (l1) => ({ l1, layer: DevnetClient.layer(l1) }))

/**
 * The L2 devnet's chains.
 *
 * @internal
 */
export const l2Names = ["base", "optimism", "linea", "celo"] as const

/**
 * An ensforge client on the L2 devnet's Ethereum whose deployment lists every L2 family. It reaches the L2 chains
 * unless `l1Only`, and never falls back to a public RPC. `client` adds options, such as a signer.
 *
 * @internal
 */
export const l2Client = Effect.fnUntraced(function*(options?: {
  readonly l1Only?: true
  readonly client?: Partial<Client.Ensforge.Options>
}) {
  const l1 = yield* Devnet.chain(L2, "l1")
  const chains = yield* Effect.all({
    base: Devnet.chain(L2, "base"),
    optimism: Devnet.chain(L2, "optimism"),
    linea: Devnet.chain(L2, "linea"),
    celo: Devnet.chain(L2, "celo")
  })
  const l1Only = options?.l1Only === true ? { transports: { [l1.chainId]: http(l1.rpcUrl) } } : {}

  return { l2: chains, layer: DevnetClient.layer(l1, { l2: chains, ...l1Only, ...options?.client }) }
})
