/**
 * @title Reading after a write
 *
 * Wait for the indexer to reach a write's block before reading from it.
 * Indexers lag the chain; reads from the chain, such as `Name.get`, need no
 * wait.
 */
import { type Ensforge, Indexer, Subname, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { receipts } = await Write.send(ens, Subname.create({ name: `pay.${name}` }))

  // Polls the indexer's status. It fails with an `IndexerError`
  // (`IndexerBehind`) when its `timeout`, 60 seconds by default, passes first.
  const last = receipts.at(-1)
  if (last !== undefined) await Indexer.waitForBlock(ens, { blockNumber: last.blockNumber })

  const subnames = await Indexer.getSubnames(ens, { name })

  return subnames.items.map((subname) => subname.name)
}
