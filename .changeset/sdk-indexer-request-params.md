---
"@ensforge/sdk": patch
---

Indexer lists send only the parameters bigname accepts on each route.

- `includeTotal` is an option of `Indexer.getNamesForAddress`, `Indexer.getHistory` and `Indexer.getEvents` only. On the other lists bigname rejected it with `invalid_input`. `getSubnames` counts its rows without it.
- `getHistory` and `getEvents` take `kinds`, the indexer's raw event kinds, such as `RecordChanged`.
- A bigname `409 stale` answer is retried with the same request, up to `retryCount` times, as bigname asks.
