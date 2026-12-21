/**
 * @title Finding where a name lives
 *
 * Tell names in ENS's registries from names in an L2 namespace or behind an
 * off-chain gateway, and read the chain an L2 name is on.
 */
import { type Ensforge, Name } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // `null` for a name in ENS's registries on the ENS chain.
  const location = await Name.getLocation(ens, { name })

  if (location === null) return { where: "ens", chainId: ens.chain.id } as const

  if (location.kind === "l2") {
    // The namespace (`basenames`, `linea`, `celonames`, `durin`,
    // `namespace`), its parent such as `base.eth`, and the L2's chain ID.
    // Writes to the name are sent on that chain.
    return { where: "l2", namespace: location.id, parent: location.parent, chainId: location.chainId } as const
  }

  // A provider's database, served through its CCIP-Read gateway. The name
  // is read through the gateway and changed through the provider's API.
  return { where: "offchain", provider: location.provider, parent: location.parent } as const
}
