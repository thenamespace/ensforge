/**
 * @title Reading every page
 *
 * Follow a list's cursor page by page. The next page loads only when the loop
 * asks for it, so `break` stops the requests.
 */
import { type Ensforge, Indexer } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const pages = Indexer.paginate((options) => Indexer.getSubnames(ens, options), { name, limit: 200 })

  const subnames: Array<string> = []
  for await (const page of pages) {
    subnames.push(...page.items.map((subname) => subname.name))
    // Stop early: the pages after this one are never requested.
    if (subnames.length >= 1_000) break
  }

  return subnames
}
