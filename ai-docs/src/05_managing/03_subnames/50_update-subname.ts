/**
 * @title Changing a subname
 *
 * Point a subname at its parent's resolver, as its parent or as its holder.
 * Whatever is left out keeps its value.
 */
import { type Ensforge, Name, Subname, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, subname: string) => {
  // The parent is the subname without its first label.
  const parent = await Name.get(ens, { name: subname.slice(subname.indexOf(".") + 1) })

  const write = Subname.update({
    name: subname,
    // `null` removes the subname's resolver.
    resolver: parent.resolver
    // `expiry` sets a later expiry on a wrapped ENSv1 subname or an ENSv2
    // subname that expires. `owner` changes an ENSv1 subname's holder; an
    // ENSv2 subname changes owner only through `Name.transfer`.
  })

  const { hash } = await Write.send(ens, write)

  return hash
}
