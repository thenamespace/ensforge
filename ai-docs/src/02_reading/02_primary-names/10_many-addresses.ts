/**
 * @title Reading the primary names of a list
 *
 * Read the primary names of many addresses at once, such as the accounts in
 * a table or an activity feed. The answer has one entry per address, in order.
 */
import { type Ensforge, Name, PrimaryName } from "@ensforge/sdk"
import type { Address } from "viem"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // A list of accounts to label. Here they come from a name's state; in an
  // app they come from the rows on screen.
  const state = await Name.get(ens, { name })
  const accounts = [state.owner, state.manager, state.registrant].filter(
    (account): account is Address => account !== null
  )

  // The reads run concurrently and share the client's multicall. Duplicates
  // are kept, so the result lines up with `accounts` index by index.
  const names = await PrimaryName.getMany(ens, { addresses: accounts })

  return accounts.map((account, index) => ({ account, name: names[index] ?? null }))
}
