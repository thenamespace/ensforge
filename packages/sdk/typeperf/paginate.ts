// Every page of an indexer list.
import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
import { mainnet } from "viem/chains"

const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })

export const names: Array<string> = []
for await (const page of Indexer.paginate((options) => Indexer.getSubnames(ens, options), { name: "ens.eth" })) {
  names.push(...page.items.map((subname) => subname.name))
}
