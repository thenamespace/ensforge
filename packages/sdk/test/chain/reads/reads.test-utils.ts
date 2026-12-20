import type { Ensforge as Client } from "@ensforge/sdk"
import { Ensforge } from "@ensforge/sdk/effect"
import { Devnet } from "devnet/effect"
import * as Effect from "effect/Effect"
import { http } from "viem"

import { toDeployment, toNamespaces } from "../../devnet/deployment.ts"
import { L2, Mainnet } from "../../devnet/index.ts"

/**
 * An ensforge client on the Mainnet devnet's L1 that never falls back to a public RPC.
 *
 * @internal
 */
export const mainnetClient = Effect.map(Devnet.chain(Mainnet, "l1"), (l1) => ({
  l1,
  layer: Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    deployment: toDeployment(l1),
    publicRpc: false
  })
}))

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
  const namespaces = toNamespaces({
    chainId: l1.chainId,
    l2Families: l1.l2Families,
    l2: {
      base: chains.base.l2Namespaces,
      optimism: chains.optimism.l2Namespaces,
      linea: chains.linea.l2Namespaces,
      celo: chains.celo.l2Namespaces
    }
  })
  const transports = Object.fromEntries([
    [l1.chainId, http(l1.rpcUrl)],
    ...(options?.l1Only === true ? [] : l2Names.map((name) => [chains[name].chainId, http(chains[name].rpcUrl)]))
  ])

  return {
    l2: chains,
    layer: Ensforge.layer({
      chain: l1.chain,
      transports,
      deployment: toDeployment({ ...l1, namespaces }),
      publicRpc: false,
      ...options?.client
    })
  }
})
