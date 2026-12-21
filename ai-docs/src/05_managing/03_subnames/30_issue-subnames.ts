/**
 * @title Issuing subnames to users
 *
 * Create subnames for other accounts and send them together. Each user owns
 * their subname; the parent's resolver answers for them.
 */
import { type Ensforge, Subname, Write } from "@ensforge/sdk"
import type { Address } from "viem"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const issue = (label: string, owner: Address) =>
    Subname.create({
      name: `${label}.${name}`,
      owner,
      // The parent's own resolver, instead of a new one per subname.
      resolver: "parent",
      records: { addresses: { eth: owner } }
    })

  // Writes sent together are merged into one plan. A wallet with EIP-5792
  // batches signs it once.
  const { hashes } = await Write.send(ens, [
    issue("alice", "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"),
    issue("bob", "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC")
  ])

  return hashes
}
