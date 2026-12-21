/**
 * @title Following outside changes
 *
 * Writes sent through ensforge refresh their reads on their own. For changes
 * made elsewhere, watch the name with `useWatchName`, or refresh its reads with
 * `useInvalidate` when your app learns about the change.
 */
import { EnsforgeProvider, useInvalidate, useWatchName } from "@ensforge/react"
import type { Ensforge } from "@ensforge/sdk"
import { createElement, Fragment } from "react"

const LiveOwner = (props: { readonly name: string }) => {
  // The state when the watch starts, then each change as blocks arrive. Each
  // change also refreshes the cached reads of the name, so `useName` and
  // `useRecords` elsewhere on the page follow it.
  const { data, error } = useWatchName({ name: props.name, records: { texts: ["url"] } })
  const invalidate = useInvalidate()

  if (error !== undefined) return error.message
  if (data === undefined) return "Loading"

  return createElement(
    Fragment,
    undefined,
    createElement("p", undefined, `Owner: ${data.state.owner ?? "none"}`),
    // `changed` lists what changed in this update, such as the owner or records.
    createElement("p", undefined, `Last change: ${data.changed.join(", ") || "none yet"}`),
    // Reads every cached read of the name again, chain and indexer reads alike.
    createElement("button", { onClick: () => invalidate({ names: [props.name] }) }, "Refresh")
  )
}

export const program = async (ens: Ensforge.Ensforge, name: string) =>
  createElement(EnsforgeProvider, { client: ens }, createElement(LiveOwner, { name }))
