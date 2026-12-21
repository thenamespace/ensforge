/**
 * Every code sample on the landing page, highlighted on the server by `highlightSnippets`. Samples must use the
 * packages' real APIs. The `home.*` samples are the playground's calls; their literal `nick.eth` (or address) is
 * swapped for the reader's input.
 */
interface Snippet {
  readonly lang: "ts" | "tsx" | "bash"
  readonly code: string
}

const ts = (code: string): Snippet => ({ lang: "ts", code: code.trim() })

export const snippets = {
  "home.profile": ts(`
import { Ensforge, Name, Records } from "@ensforge/sdk"
import { mainnet } from "viem/chains"

const ens = Ensforge.make({ chain: mainnet })

const [state, records, avatar] = await Promise.all([
  Name.get(ens, { name: "nick.eth" }),
  Records.get(ens, {
    name: "nick.eth",
    texts: ["description", "url", "com.github", "com.twitter", "org.telegram", "com.discord", "email"],
    addresses: ["eth"]
  }),
  Records.getAvatar(ens, { name: "nick.eth" })
])
`),
  "home.address.eth": ts(`
import { Records } from "@ensforge/sdk"
import { ens } from "./ens"

const address = await Records.getAddress(ens, { name: "nick.eth" })
// "0x…" | null
`),
  "home.address.btc": ts(`
import { Records } from "@ensforge/sdk"
import { ens } from "./ens"

const address = await Records.getAddress(ens, { name: "nick.eth", coin: "btc" })
// "bc1…" | null
`),
  "home.address.base": ts(`
import { Records } from "@ensforge/sdk"
import { ens } from "./ens"

const address = await Records.getAddress(ens, { name: "nick.eth", coin: { chainId: 8453 } })
// "0x…" | null
`),
  "home.primaryName": ts(`
import { PrimaryName } from "@ensforge/sdk"
import { ens } from "./ens"

const name = await PrimaryName.get(ens, {
  address: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
})
// "vitalik.eth" | null
`),
  "home.avatar": ts(`
import { Records } from "@ensforge/sdk"
import { ens } from "./ens"

const src = await Records.getAvatar(ens, { name: "nick.eth" })
// An https URL, even for ipfs://, ar:// and NFT avatars
`),
  "home.batch": ts(`
import { Name, Records } from "@ensforge/sdk"
import { ens } from "./ens"

// Reads made together share one multicall.
const [address, avatar, url, state] = await Promise.all([
  Records.getAddress(ens, { name: "nick.eth" }),
  Records.getAvatar(ens, { name: "nick.eth" }),
  Records.getText(ens, { name: "nick.eth", key: "url" }),
  Name.get(ens, { name: "nick.eth" })
])
`)
} satisfies Record<string, Snippet>

export type SnippetId = keyof typeof snippets
