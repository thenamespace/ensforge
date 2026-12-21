/**
 * @title Approving a delegate for a name's records
 *
 * Let another account write one name's records on its PublicResolver. The
 * resolver keeps delegates per owner, so the delegate loses access when the
 * name changes hands.
 */
import { Approval, type Ensforge, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Only the owner the resolver checks may approve. A PermissionedResolver
  // has roles instead: use `Permission.setRecordAccess` there.
  const write = Approval.setDelegate({
    name,
    delegate: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    approved: true
  })

  const { hash } = await Write.send(ens, write)

  return hash
}
