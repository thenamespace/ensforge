/**
 * @title Listing subnames page by page
 *
 * The list hooks load pages from the client's indexer. The first page loads on
 * mount, and `loadMore` loads the next one.
 */
import { EnsforgeProvider, useSubnames } from "@ensforge/react"
import type { Ensforge } from "@ensforge/sdk"
import { createElement, Fragment } from "react"

const Subnames = (props: { readonly name: string }) => {
  const { items, hasMore, loadMore, isLoading, isLoadingMore, error } = useSubnames({ name: props.name })

  if (isLoading) return "Loading"
  if (error !== undefined) return error.message

  return createElement(
    Fragment,
    undefined,
    items.map((subname) => createElement("p", { key: subname.name }, subname.name)),
    hasMore && createElement("button", { onClick: loadMore, disabled: isLoadingMore }, "Load more")
  )
}

// Indexer reads need a client with an indexer, such as
// `Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })`. Without
// one, they fail with `ConfigError` (`IndexerNotConfigured`).
export const program = async (ens: Ensforge.Ensforge, name: string) =>
  createElement(EnsforgeProvider, { client: ens }, createElement(Subnames, { name }))
