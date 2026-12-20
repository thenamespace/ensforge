---
"@ensforge/sdk": minor
---

Indexer reads are rebuilt for 1.3.0. Pass an indexer to the client with `Ensforge.make({ indexer })`, then read with the `Indexer` module in both APIs: `getName`, `getNamesForAddress`, `getSubnames`, `getHistory`, `getEvents`, `search`, `lookup`, `getNamesByExpiry`, `getPrimaryName`, `getRecords`, `getPermissions`, `getRegistry`, `getRegistryLabels`, `getResolver`, `getResolverLinks`, `getResolverRoles`, `getResolvers`, `getNamespace` and `getStatus`.

- `IndexerBigname.make`, `IndexerGoldsky.make` and `IndexerFallback.make` replace `bigname()`, `goldsky()` and `fallback()` from `@ensforge/sdk/indexer`. `Indexer.make` takes Effect functions. `Indexer.fromPromise` replaces `defineIndexer`. `.extend(indexerActions())` is removed.
- `Indexer.paginate` returns an `AsyncIterable` in the Promise API and a `Stream` in the Effect API.
- `getName`, `getRecords`, `getRegistry`, `getResolver` and `getNamespace` answer `null` for an unknown resource, and fail with `IndexerError` (`IndexerNotFound`) with `strict`.
- The answer models live in `IndexerModel`. `IndexedNameDetail` gains `canonicalName` and `unresolvableReason`. `IndexedPrimaryName.coinType` is a `bigint`.
- Failures are the new `IndexerError` family: `IndexerUnsupported`, `IndexerUnavailable`, `IndexerRateLimited`, `IndexerBehind`, `IndexerRequestRejected`, `IndexerResponseInvalid` and `IndexerNotFound`. A read without an indexer fails with `ConfigError` (`IndexerNotConfigured`).
- Every answer is decoded with Schema: addresses are checksummed, and times and token ids are exact `bigint`s.
- `base.eth` reads as an ENS name; its subnames are Basenames.
- What an indexer serves is read from its `/status` and `/namespaces` routes and cached on the Effect Clock, in the indexer value.
