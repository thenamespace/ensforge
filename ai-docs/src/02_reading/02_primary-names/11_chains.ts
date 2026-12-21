/**
 * @title Reading primary names on other chains
 *
 * An address can choose a different primary name on each L2, and a default
 * name for every EVM chain. Pass the chain the app runs on as `coin`.
 */
import { type Ensforge, PrimaryName, Records } from "@ensforge/sdk"
import { base } from "viem/chains"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const address = await Records.getAddress(ens, { name, strict: true })

  const [onEthereum, onBase, fallback] = await Promise.all([
    PrimaryName.get(ens, { address }),
    // The Base primary name, or the default name when Base has none. It is
    // read on Base when the client reaches Base, through a transport or the
    // public RPC, and through Ethereum otherwise.
    PrimaryName.get(ens, { address, coin: { chainId: base.id } }),
    // The name every EVM chain falls back to.
    PrimaryName.get(ens, { address, coin: "default" })
  ])

  return { address, onEthereum, onBase, fallback }
}
