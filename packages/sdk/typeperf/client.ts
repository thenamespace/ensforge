// An app on public RPCs: the client, three reads and a write.
import { Ensforge, Name, PrimaryName, Records, Write } from "@ensforge/sdk"
import { mainnet } from "viem/chains"

const ens = Ensforge.make({ chain: mainnet })

export const state = await Name.get(ens, { name: "nick.eth" })
export const records = await Records.get(ens, { name: "nick.eth", texts: ["url"], addresses: ["eth", "btc"] })
export const primary = await PrimaryName.get(ens, { address: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5" })
export const sent = await Write.send(ens, Records.set({ name: "nick.eth", texts: { url: "https://ens.domains" } }))
