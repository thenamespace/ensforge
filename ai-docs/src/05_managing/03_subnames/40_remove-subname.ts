/**
 * @title Removing a subname
 *
 * Remove a subname as its parent's owner: its owner and resolver are cleared
 * on ENSv1, and it is unregistered on ENSv2.
 */
import { type Ensforge, NameError, Subname, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, subname: string) => {
  try {
    const { hash } = await Write.send(ens, Subname.remove({ name: subname }))

    return hash
  } catch (error) {
    // With an indexer, an ENSv1 subname that has subnames of its own is kept:
    // they would keep resolving. `allowOrphanedSubnames: true` removes it
    // anyway.
    if (NameError.isNameError(error) && error.reason._tag === "NameHasSubnames") return null
    throw error
  }
}
