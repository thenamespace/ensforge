---
title: "Writing with hooks"
description: "Named write hooks, any write with useWrite, progress, and reviewing a plan before the wallet prompt."
---

Write hooks return a `WriteResult`: `send`, `sendAsync`, `status`, `isPending`, `data`, `error`, `steps` and `reset`.
Each named hook, such as `useSetRecords`, `useRegister` or `useTransferName`, builds its write from options and sends
it with `Write.send`. `useWrite` sends any write, or several writes planned in order as one plan.

- The client needs a signer: a `wallet`, a local `account`, or a client from `fromConfig` (`@ensforge/sdk/Wagmi`).
- `send` puts the outcome in the hook's state. `sendAsync` also returns a Promise of this send's own outcome.
- `steps` lists the plan's progress, one event per step change: `waiting`, `submitted`, `confirmed`, `failed`.
- Once a send succeeds, the reads of the names and addresses it touched refresh: chain reads at once, indexer reads
  once the indexer reports the write's block.
- `reset` clears the state. It never interrupts a send.
- A send keeps the client it started with, and goes on when the provider gets another client or unmounts.
- `usePrepare` plans a write without sending it, for a review screen. It plans again when a name it is about, that
  name's parent or the account changes.
