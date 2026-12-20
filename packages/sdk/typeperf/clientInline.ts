// The client with transports and a wallet created inline, where their types are inferred.
import { Ensforge, Name, PrimaryName, Records, Write } from "@ensforge/sdk"
import { createWalletClient, http } from "viem"
import { base, mainnet } from "viem/chains"

const ens = Ensforge.make({
  chain: mainnet,
  transports: { [mainnet.id]: http("https://rpc.example"), [base.id]: http("https://base.example") },
  wallet: createWalletClient({ chain: mainnet, transport: http() })
})

export const state = await Name.get(ens, { name: "nick.eth" })
export const records = await Records.get(ens, { name: "nick.eth", texts: ["url"], addresses: ["eth", "btc"] })
export const primary = await PrimaryName.get(ens, { address: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5" })
export const sent = await Write.send(ens, Records.set({ name: "nick.eth", texts: { url: "https://ens.domains" } }))
