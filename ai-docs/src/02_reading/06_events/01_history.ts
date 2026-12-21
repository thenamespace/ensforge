/**
 * @title Reading a name's recent events
 *
 * Read what happened to a name over a block range: registrations, transfers,
 * resolver changes and record changes, in chain order.
 */
import { Ensforge, Event } from "@ensforge/sdk"
import { getBlockNumber } from "viem/actions"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // A recent window keeps the number of `eth_getLogs` requests small. About a
  // week of Ethereum blocks. `Ensforge.viemClient` is the client's own viem
  // client, for calls ensforge does not make.
  const latest = await getBlockNumber(Ensforge.viemClient(ens))
  const fromBlock = latest > 50_000n ? latest - 50_000n : 0n

  const events = await Event.get(ens, {
    name,
    fromBlock,
    // Leave `types` out to read every kind.
    types: ["registration", "transfer", "resolver", "record"]
  })

  return events.map((event) => ({
    // The indexer's vocabulary, the same for ENSv1 and ENSv2.
    type: event.type,
    action: event.action,
    // The Solidity event and its decoded arguments, such as `TextChanged`
    // with `key` and `value`.
    event: event.event,
    args: event.args,
    protocol: event.protocol,
    blockNumber: event.blockNumber,
    transactionHash: event.transactionHash
  }))
}
