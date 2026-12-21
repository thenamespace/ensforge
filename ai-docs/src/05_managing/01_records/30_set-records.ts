/**
 * @title Updating a profile
 *
 * Write several records of a name in one transaction: texts, addresses and the
 * content hash. ensforge finds the name's resolver and checks that the signer
 * may write to it before the wallet prompt.
 */
import { type Ensforge, Records, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const write = Records.set({
    name,
    // `null` deletes a record. A record left out keeps its value.
    texts: { description: "Building on ENS", url: "https://example.com", "com.twitter": null },
    // Coins by symbol or by coin type. Each address is checked in its coin's
    // format.
    addresses: { eth: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045" },
    contentHash: "ipfs://bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4"
  })

  // One `multicall` on the resolver, whichever kind it is. A signer that may
  // not write the records fails with an `AuthorizationError` (`NotOwner`,
  // `MissingRoles` or `FuseBurned`) before anything is signed.
  const { hash } = await Write.send(ens, write)

  return hash
}
