/**
 * @title Reading at a block
 *
 * Pin reads to one block number so several calls see the same state, or read
 * at the `finalized` tag when the answer must not change with a reorg.
 */
import { Ensforge, Name, Records } from "@ensforge/sdk"
import { getBlockNumber } from "viem/actions"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // The ENS chain's viem client, for the calls ensforge does not make.
  const blockNumber = await getBlockNumber(Ensforge.viemClient(ens))

  // Both reads answer about the same block, even if a transaction lands
  // between them. A block applies to the ENS chain: a name that lives on an
  // L2 is read on the ENS chain when a block number is given.
  const [state, records] = await Promise.all([
    Name.get(ens, { name, blockNumber }),
    Records.get(ens, { name, texts: ["description"], blockNumber })
  ])

  // A settled answer, for checks before something irreversible. `safe` is
  // the faster, less settled tag. Make the client with `blockTag` to use one
  // for every read.
  const settled = await Records.getAddress(ens, { name, blockTag: "finalized" })

  return { blockNumber, owner: state.owner, description: records.texts.description, settled }
}
