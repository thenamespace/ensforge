/**
 * @title Showing an address's primary name
 *
 * Show the name an address chose instead of the address itself. The name
 * counts only when it resolves back to the address, so nobody can claim
 * another account's name.
 */
import { type Ensforge, PrimaryName, Records } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // In an app the address comes from the connected wallet or a transaction.
  // Here it is the address the name points at.
  const address = await Records.getAddress(ens, { name, strict: true })

  // The primary name on Ethereum. It is `null` when the address has none, or
  // when its name does not resolve back to the address.
  const primaryName = await PrimaryName.get(ens, { address })

  // Show the name when there is one, and the address otherwise.
  return primaryName ?? address
}
