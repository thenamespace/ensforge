/**
 * @title Reading a name and its history
 *
 * Read what the indexer knows about a name, and its events newest first.
 * Every answer says which indexer gave it and the chain state it was read at.
 */
import { type Ensforge, Indexer } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // `null` when the indexer does not know the name. `strict: true` fails with
  // an `IndexerError` (`IndexerNotFound`) instead.
  const indexed = await Indexer.getName(ens, { name })

  // `Event.get` reads a block range from the chain instead, without an
  // indexer.
  const history = await Indexer.getHistory(ens, { name, types: ["record"] })

  return {
    owner: indexed?.owner ?? null,
    expiresAt: indexed?.expiresAt ?? null,
    // The indexer that answered, such as `"bigname"`, and the block it read.
    indexer: indexed?.indexer ?? null,
    blockNumber: indexed?.asOf?.blockNumber ?? null,
    events: history.items.map((event) => ({ type: event.type, action: event.action, block: event.blockNumber }))
  }
}
