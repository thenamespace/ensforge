// Reads through a viem client the app already has.
import { Ensforge, Name, Records } from "@ensforge/sdk"
import { createPublicClient, http } from "viem"
import { mainnet } from "viem/chains"

const ens = Ensforge.fromViem(createPublicClient({ chain: mainnet, transport: http() }))

export const state = await Name.get(ens, { name: "nick.eth" })
export const records = await Records.get(ens, { name: "nick.eth", texts: ["url"], addresses: ["eth"] })
