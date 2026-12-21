/**
 * @title Sharing records between names
 *
 * Make a subname show the same records as its parent. Linked names share one
 * record set on their PermissionedResolver: a change to it shows on every
 * name linked to it.
 */
import { type Ensforge, Resolver, Subname, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const subname = `app.${name}`

  // Both names must be on the same PermissionedResolver, and `name` must hold
  // records there: give the subname its parent's resolver.
  await Write.send(ens, Subname.create({ name: subname, resolver: "parent" }))

  // `to: null` unlinks a name: it gets a new, empty record set.
  const { hash } = await Write.send(ens, Resolver.link({ name: subname, to: name }))

  return hash
}
