# Reading a name's history

The `Event` module reads a name's ENS events from the chain, across ENSv1 and ENSv2, in one shape.

- `Event.get` reads a name's events over a block range, in chain order. It reads the contracts that hold the name at
  `toBlock`, and the resolvers the range sets for it. `types` filters by kind: `registration`, `renewal`,
  `transfer`, `resolver`, `record` and more.
- `Event.watch` calls `onEvents` with a name's new events as blocks arrive, and returns the function that stops it. It
  reads each block once, so it does not report what a reorg changes.
- `Name.watch` calls `onChange` with the name's state, then with each change to it, and reads again only what the
  events changed. Use it to keep a screen up to date. It reads everything again after a reorg.
- `Event.decode` picks the ENS events out of logs or receipts, with no request.

RPC providers limit log ranges. `Event.get` splits a range the provider rejects, and fails with `ChainError`
(`LogRangeTooLarge`) after `maxRequests` requests (500 by default). Over more than 5,000 blocks it reads only the
transfers to or from the name's holder at `toBlock`, for wrapped, `.eth` second-level and top-level names. A name's whole history, or an address's, needs
an indexer: see `Indexer.getHistory`.

## Reading a name's recent events

Read what happened to a name over a block range: registrations, transfers,
resolver changes and record changes, in chain order.

```ts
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
```

## More examples

- **[Keeping a screen up to date](./10_watching-a-name.ts)**:
  Watch a name and update what the screen shows when its state, records or
  primary name change. The watch reads again only what each event changed.
