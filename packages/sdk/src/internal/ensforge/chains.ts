import { type Chain, defineChain, http, type Transport } from "viem"

import type * as Ensforge from "../../Ensforge.ts"

// Multicall3's address on every chain below.
const multicall3 = { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } as const

const define = (
  id: number,
  name: string,
  rpc: string,
  currency: { readonly name: string; readonly symbol: string } = { name: "Ether", symbol: "ETH" }
): Chain =>
  defineChain({
    id,
    name,
    nativeCurrency: { ...currency, decimals: 18 },
    rpcUrls: { default: { http: [rpc] } },
    contracts: { multicall3 }
  })

// The chains L2 namespaces live on, with a public RPC each, for reading names on a chain the app gave no transport
// for. Only what reads and plain transactions need: viem's full definitions add formatters (about 6 kB gzip for
// these chains) that reads never use.
const known: ReadonlyMap<number, Chain> = new Map(
  [
    define(8453, "Base", "https://mainnet.base.org"),
    define(84532, "Base Sepolia", "https://sepolia.base.org"),
    define(10, "OP Mainnet", "https://mainnet.optimism.io"),
    define(11155420, "OP Sepolia", "https://sepolia.optimism.io"),
    define(42161, "Arbitrum One", "https://arb1.arbitrum.io/rpc"),
    define(421614, "Arbitrum Sepolia", "https://sepolia-rollup.arbitrum.io/rpc"),
    define(59144, "Linea Mainnet", "https://rpc.linea.build"),
    define(59141, "Linea Sepolia Testnet", "https://rpc.sepolia.linea.build"),
    // Scroll Sepolia (534351) has no working public RPC; a transport in `transports` still reaches it.
    define(534352, "Scroll", "https://rpc.scroll.io"),
    define(137, "Polygon", "https://polygon.drpc.org", { name: "POL", symbol: "POL" }),
    define(80002, "Polygon Amoy", "https://polygon-amoy.drpc.org", { name: "POL", symbol: "POL" }),
    define(42220, "Celo", "https://forno.celo.org", { name: "CELO", symbol: "CELO" }),
    define(11142220, "Celo Sepolia Testnet", "https://forno.celo-sepolia.celo-testnet.org", {
      name: "CELO",
      symbol: "S-CELO"
    }),
    define(480, "World Chain", "https://worldchain-mainnet.g.alchemy.com/public"),
    define(4801, "World Chain Sepolia", "https://worldchain-sepolia.g.alchemy.com/public")
  ].map((chain) => [chain.id, chain] as const)
)

/**
 * How ensforge reaches each chain: its definition and its transport, or `undefined` when it cannot.
 *
 * @internal
 */
export interface Routes {
  readonly chainOf: (chainId: number) => Chain | undefined
  readonly transportOf: (chainId: number) => Transport | undefined
}

/**
 * The routes `options` configure: `transports` first, then each known chain's public RPC unless `publicRpc` is off.
 *
 * @internal
 */
export const routes = (options: Ensforge.Ensforge.Options): Routes => {
  const chainOf = (chainId: number) => chainId === options.chain.id ? options.chain : known.get(chainId)

  return {
    chainOf,
    transportOf: (chainId) => {
      const configured = options.transports?.[chainId]
      if (configured !== undefined) return configured

      // `http()` without a URL uses the chain's default RPC.
      return options.publicRpc !== false && chainOf(chainId) !== undefined ? http() : undefined
    }
  }
}
