/**
 * @title Configuring a client for production
 *
 * Set the transports, the storage gateways, an indexer and where sent writes
 * keep their progress. Every option has a default, so set only what the
 * application needs.
 */
import { Ensforge, IndexerBigname, Plan } from "@ensforge/sdk"
import { http } from "viem"
import { base, mainnet } from "viem/chains"

export const program = async () => {
  const ens = Ensforge.make({
    chain: mainnet,
    transports: {
      [mainnet.id]: http(process.env["MAINNET_RPC_URL"]),
      [base.id]: http(process.env["BASE_RPC_URL"])
    },
    // Fail with `ConfigError` (`ChainNotConfigured`) for a chain without a
    // transport, instead of using its rate-limited public RPC.
    publicRpc: false,
    // Gateways that turn `ipfs://`, `ar://` and `bzz://` avatars and content
    // hashes into URLs a browser loads.
    gateways: { ipfs: "https://dweb.link" },
    // The indexer `Indexer` reads and some writes use, such as listing the
    // names an address owns. Without one, they fail with `ConfigError`
    // (`IndexerNotConfigured`).
    indexer: IndexerBigname.make(),
    // Where sent plans keep their progress, so a write interrupted by a
    // reload resumes. The default keeps it in memory.
    storage: Plan.memoryStorage()
  })

  // The settings with the defaults filled in.
  return { blockTag: ens.config.blockTag, simulate: ens.config.simulate, indexer: ens.config.indexer?.key ?? null }
}
