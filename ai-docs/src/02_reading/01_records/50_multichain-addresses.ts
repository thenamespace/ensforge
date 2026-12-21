/**
 * @title Reading an address for each chain
 *
 * Read the address a name receives funds at on each EVM chain an app
 * supports. A chain without an address of its own falls back to the name's
 * default EVM address (ENSIP-19).
 */
import { type Ensforge, Records } from "@ensforge/sdk"
import { arbitrum, base, mainnet, optimism, polygon } from "viem/chains"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const chains = [mainnet, base, optimism, arbitrum, polygon]

  // Concurrent reads of one name share the client's multicall.
  const addresses = await Promise.all(
    chains.map((chain) => Records.getAddress(ens, { name, coin: { chainId: chain.id } }))
  )

  // `null` when the name has no address for the chain and no default. A
  // chain whose address is set to the zero address also reads as `null`: the
  // owner opted out of that chain, so the default does not apply.
  return chains.map((chain, index) => ({ chain: chain.name, address: addresses[index] ?? null }))
}
