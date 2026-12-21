/**
 * @title Letting a collaborator write one record
 *
 * Give another account access to some of a name's records, whatever resolver
 * the name uses: roles on a PermissionedResolver, a delegate on a
 * PublicResolver.
 */
import { type Ensforge, Permission, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const write = Permission.setRecordAccess({
    name,
    grantee: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    // Selected as `Records.get` selects them.
    records: { texts: ["url", "description"] },
    // A PublicResolver delegate writes every record of the name. Confirm that
    // the access may reach beyond the records named.
    allowScopeWidening: true
  })

  // `revoke: true` takes the access away.
  const { hash } = await Write.send(ens, write)

  return hash
}
