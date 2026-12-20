---
"@ensforge/sdk": minor
---

The new `Event` module reads ENS events from the chain in both APIs. It replaces `getEvents` and `watch`.

- `Event.get` reads the events of a name between two blocks. Ranges the RPC provider rejects are split in half. Past `maxRequests` requests it fails with `ChainError` (`LogRangeTooLarge`).
- `Event.watch` polls for new events. It calls `onEvents` with each batch and `onError` with an `EnsforgeError`. The Effect API returns a `Stream`.
- `Event.decode` decodes logs or receipts into events without a request.
- Each event has a `type`, an `action`, the `protocol` (`"v1"`, `"v2"` or `null`), the name when it is known, and its decoded `args`.
