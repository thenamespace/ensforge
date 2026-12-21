/**
 * @title Reading with any read
 *
 * `useRead` takes a read definition and its options. Use the definitions in
 * the `*Reads` namespaces, or make your own with `Read.make` from the sdk's
 * Effect functions.
 */
import { EnsforgeProvider, Read, RecordsReads, useRead, useReads } from "@ensforge/react"
import type { Ensforge } from "@ensforge/sdk"
import { Records } from "@ensforge/sdk/effect"
import { Effect } from "effect"
import { createElement } from "react"

// A read of your own: a stable key and an Effect function that reads with the
// provided client. Make it once, at module level: answers are cached under
// the key, and the key must be the same on the server and in the browser.
const socials = Read.make({
  key: "app/socials",
  run: (options: { readonly name: string }) =>
    Records.get({ name: options.name, texts: ["com.twitter", "com.github"] }).pipe(
      Effect.map((records) =>
        [records.texts["com.twitter"], records.texts["com.github"]].filter((handle) => handle !== null)
      )
    )
})

const Card = (props: { readonly name: string; readonly friends: ReadonlyArray<string> }) => {
  // A read definition ensforge ships, with its own freshness: it counts as
  // fresh for a minute and refreshes when the window regains focus.
  const url = useRead(RecordsReads.getText, { name: props.name, key: "url" }, {
    staleTime: "1 minute",
    refreshOnWindowFocus: true
  })
  const handles = useRead(socials, { name: props.name })
  // A changing number of reads, such as one per row. Their RPC calls share the
  // client's batches.
  const addresses = useReads(props.friends.map((friend) => [RecordsReads.getAddress, { name: friend }] as const))

  return createElement(
    "section",
    undefined,
    createElement("a", { href: url.data ?? undefined }, url.data ?? "No URL"),
    createElement("p", undefined, handles.data?.join(", ") ?? ""),
    createElement("button", { onClick: handles.refresh, disabled: handles.isRefreshing }, "Refresh"),
    addresses.map((address, i) => createElement("p", { key: props.friends[i] }, address.data ?? "Not set"))
  )
}

export const program = async (ens: Ensforge.Ensforge, name: string) =>
  createElement(EnsforgeProvider, { client: ens }, createElement(Card, { name, friends: [name] }))
