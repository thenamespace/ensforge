/**
 * @title Hashing and encoding a name
 *
 * Contracts identify names by hashes, not text. Compute the namehash, the
 * labelhash, the DNS wire format and the `.eth` registrar token ID.
 */
import type { Ensforge } from "@ensforge/sdk"
import { Name } from "@ensforge/sdk"

export const program = async (_ens: Ensforge.Ensforge, name: string) => {
  // Every helper normalizes first, so `Nick.ETH` and `nick.eth` hash alike.
  const parsed = Name.parseUnsafe(name)

  return {
    labels: parsed.labels,
    parent: parsed.parent,
    // The node the ENS registries and resolvers key the name by (ENSIP-1).
    namehash: Name.namehashUnsafe(name),
    // The hash of the first label alone.
    labelhash: Name.labelhashUnsafe(parsed.label),
    // The DNS wire format the Universal Resolver and ENSv2 contracts take.
    dnsEncoded: Name.dnsEncodeUnsafe(name),
    // The ERC-721 token ID of a `.eth` second-level name in the ENSv1
    // registrar. The NameWrapper and ENSv2 number tokens their own way:
    // `Name.get` reports the ID each one uses.
    tokenId: parsed.is2ld && parsed.tld === "eth" ? Name.toTokenIdUnsafe(name) : null
  }
}
