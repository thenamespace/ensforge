/**
 * @title Choosing an indexer
 *
 * Read lists the chain cannot answer through bigname, and fall back to
 * Goldsky when bigname is down, rate limiting, behind, or does not serve the
 * read.
 */
import { Ensforge, IndexerBigname, IndexerFallback, IndexerGoldsky } from "@ensforge/sdk"
import { http } from "viem"
import { mainnet } from "viem/chains"

export const program = async () => {
  const indexer = IndexerFallback.make([
    IndexerBigname.make({
      // Headers go with every request, such as an API key or a proxy's token.
      ...(process.env["INDEXER_TOKEN"] === undefined
        ? {}
        : { headers: { authorization: process.env["INDEXER_TOKEN"] } }),
      // Revalidate repeated reads with ETags: an unchanged answer is a `304`
      // and comes from memory.
      cache: true
    }),
    // Goldsky reads only the latest state, and serves Basenames.
    IndexerGoldsky.make()
  ])

  // Make the indexer once and reuse it: its caches belong to the value, so
  // every client made with it shares them.
  const ens = Ensforge.make({
    chain: mainnet,
    transports: { [mainnet.id]: http(process.env["MAINNET_RPC_URL"]) },
    indexer
  })

  // `Indexer` reads now go through the fallback. Each answer reports the
  // indexer that gave it, as `indexer`.
  return ens.config.indexer?.key
}
