/**
 * @title Reading a profile
 *
 * Read the records a profile card shows with the named hooks. Each hook caches
 * its answer, so other components reading the same records share it.
 */
import { EnsforgeProvider, useAvatar, usePrimaryName, useRecords } from "@ensforge/react"
import type { Ensforge } from "@ensforge/sdk"
import { createElement } from "react"

const Profile = (props: { readonly name: string }) => {
  // One request for the whole selection. The selection decides the shape of
  // `data`, as it does for `Records.get`.
  const records = useRecords({ name: props.name, texts: ["description", "url"], addresses: ["eth"] })
  // The avatar record as a URL a browser loads, with NFT avatars resolved.
  const avatar = useAvatar({ name: props.name })
  const address = records.data?.addresses.eth
  // `undefined` options keep the hook idle until the address is known.
  const primary = usePrimaryName(address ? { address } : undefined)

  if (records.isLoading) return "Loading"
  if (records.error !== undefined) return records.error.message

  return createElement(
    "article",
    undefined,
    avatar.data ? createElement("img", { src: avatar.data, alt: "" }) : null,
    createElement("h2", undefined, props.name),
    // A record that is not set reads as `null`.
    createElement("p", undefined, records.data?.texts.description ?? "No description"),
    // The primary name of the address the name points to: when it is not the
    // name itself, the profile can say so.
    primary.data !== undefined && primary.data !== props.name
      ? createElement("p", undefined, `The address's primary name is ${primary.data ?? "not set"}`)
      : null
  )
}

export const program = async (ens: Ensforge.Ensforge, name: string) =>
  createElement(EnsforgeProvider, { client: ens }, createElement(Profile, { name }))
