---
title: "Reading a name's history"
description: "A name's past events from the chain and new events as they happen."
---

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
