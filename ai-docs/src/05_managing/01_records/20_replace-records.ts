/**
 * @title Replacing every record
 *
 * Delete every record of a name and write a new set in the same transaction,
 * so the name never resolves to a half-cleared profile.
 */
import { type Ensforge, Records, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // `clear: true` deletes every record before the new ones are written. On a
  // PermissionedResolver it gives the name a fresh record set, which needs the
  // `link` role.
  const write = Records.set({
    name,
    clear: true,
    texts: { url: "https://example.com" },
    addresses: { eth: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045" }
  })

  const { hash } = await Write.send(ens, write)

  return hash
}
