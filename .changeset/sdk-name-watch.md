---
"@ensforge/sdk": minor
---

`Name.watch` watches a name's state as blocks arrive. The Promise API calls `onChange` and returns the function that stops watching; the Effect API returns a `Stream`.

- The first change is the state when the watch starts. Each later one lists what changed (`State` fields, `records`, `primaryName`, `permissions`) and the ENS events that changed it.
- It reads again only what the events changed: the state, the `records` you select, and with `primaryName: true` whether the name is its owner's primary name. It follows a new resolver's events from the next block, and reads the state again when a block passes the expiry or the end of the grace period.
- It subscribes to new blocks on WebSocket and IPC transports and polls the latest block on others. When the chain reorganizes, it reads everything again at the new head.
