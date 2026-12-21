// Several writes sent as one plan, with a tuple of values back.
import { Ensforge, Name, PrimaryName, Records, Write } from "@ensforge/sdk"
import { mainnet } from "viem/chains"

const ens = Ensforge.make({ chain: mainnet })

export const sent = await Write.send(ens, [
  Records.set({
    name: "nick.eth",
    texts: { url: "https://ens.domains" },
    addresses: { eth: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5" }
  }),
  PrimaryName.set({ name: "nick.eth" }),
  Name.transfer({ name: "pay.nick.eth", to: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5" })
])
