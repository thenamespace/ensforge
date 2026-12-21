/**
 * @title Listing names
 *
 * List the names an address owns, a name's subnames, and names found by
 * label. The chain cannot answer these with a few reads; the client's indexer
 * can.
 */
import { type Ensforge, Indexer, Name } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  // `relation` also takes "manager", "roleHolder", "resolvesTo" and
  // "formerOwner"; the default, "any", is owner, manager and role holder.
  const owned = await Indexer.getNamesForAddress(ens, { address: owner, relation: "owner" })

  // A name's direct children, and a search by label.
  const subnames = await Indexer.getSubnames(ens, { name, limit: 100 })
  const found = await Indexer.search(ens, { query: name.split(".")[0] ?? name })

  // Each list answers one page: `items`, `cursor`, `hasMore` and
  // `totalCount`, when the indexer counts it.
  return {
    owned: owned.items.map((item) => item.name),
    subnames: subnames.items.map((item) => item.name),
    found: found.items.map((item) => item.name),
    moreSubnames: subnames.hasMore
  }
}
