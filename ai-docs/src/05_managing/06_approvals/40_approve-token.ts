/**
 * @title Approving an address for one name
 *
 * Approve an address for one name's token, such as an escrow contract. Only
 * ENSv1 `.eth` second-level names, wrapped names and L2 names have a token
 * approval.
 */
import { Approval, type Ensforge, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // `to: null` clears the approval. A wrapped name that burned
  // `cannotApprove` keeps its approval: the write fails with an
  // `AuthorizationError` (`FuseBurned`).
  const write = Approval.setToken({ name, to: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" })

  const { hash } = await Write.send(ens, write)

  return hash
}
