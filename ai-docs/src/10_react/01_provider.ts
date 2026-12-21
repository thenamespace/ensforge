/**
 * @title Providing a client
 *
 * Wrap the app in `EnsforgeProvider` once, near the root. Every hook below it
 * reads and writes with its client and shares one cache of reads.
 */
import { EnsforgeProvider, useName } from "@ensforge/react"
import type { Ensforge } from "@ensforge/sdk"
import { createElement } from "react"

// A component reads with a hook. It never makes a client of its own.
const Owner = (props: { readonly name: string }) => {
  const { data, error, isLoading } = useName({ name: props.name })

  if (isLoading) return "Loading"
  // `error` is the error the sdk's Promise API rejects with, such as an
  // `InputError` (`InvalidName`) for a name that does not normalize.
  if (error !== undefined) return `Could not read ${props.name}: ${error.message}`

  return `${props.name} is owned by ${data?.owner ?? "nobody"}`
}

// Make the client once, at module level, with `Ensforge.make`: the provider
// keeps its cache across renders, and a client for the same chain, account and
// indexer reuses the cached reads.
export const program = async (ens: Ensforge.Ensforge, name: string) =>
  // `defaults` sets the freshness of every read below. A hook can set its own.
  createElement(
    EnsforgeProvider,
    { client: ens, defaults: { staleTime: "30 seconds" } },
    createElement(Owner, { name })
  )
