## Querying an indexer

Some questions the chain cannot answer with a few reads: the names an address owns, a name's subnames, its whole
history, a search by label. An indexer answers them. The `Indexer` module reads through the indexer the client was
made with: `Ensforge.make({ chain, indexer })`.

- `IndexerBigname.make()`: the bigname indexer (`https://api.bigname.sh`, `https://sepolia.api.bigname.sh`), the one
  the ENS app reads. It serves ENSv1 and ENSv2 names, records, subnames, history, permissions, registries and
  resolvers, and reads at a snapshot (`at`) or at `safe` or `finalized` finality.
- `IndexerGoldsky.make()`: the Goldsky-hosted indexer (`https://ens-api.goldsky.com`, mainnet), which serves
  bigname's API with fewer fields, and Basenames. It reads only the latest state.
- `IndexerFallback.make([a, b])`: asks each indexer in order. The next one is asked when one is unavailable, rate
  limiting, behind, or does not serve the read. Not found is an answer.
- `Indexer.make` (Effect functions) and `Indexer.fromPromise` (Promise functions) wrap your own API. Implement only
  the methods you serve.

Other chains need `url`. Pass `headers` for an API key, never the URL, which `Ensforge.cacheKey` holds. `cache: true`
revalidates repeated bigname reads with ETags. [Choosing an indexer](./ai-docs/src/13_production/20_indexers.ts) makes
a client with a fallback of both.

Without an indexer, `Indexer` reads fail with `ConfigError` (`IndexerNotConfigured`).

Lists answer a page: `items`, `cursor`, `hasMore` and `totalCount`. Pass the `cursor` back for the next page, or let
`Indexer.paginate` follow it. `Indexer.lookup` answers the first page of each address's names: `hasMore` on a result
says when `Indexer.getNamesForAddress` has others.

`Indexer.getName`, `Indexer.getRecords`, `Indexer.getPrimaryName`, `Indexer.getRegistry` and `Indexer.getResolver`
answer `null` when the indexer does not know the resource. With `strict: true` they fail with `IndexerError`
(`IndexerNotFound`) instead.

Indexers lag the chain. After a write, wait for the indexer to reach the write's block with `Indexer.waitForBlock`
before reading from it. Reads from the chain (`Records.get`, `Name.get`) need no wait.

Indexer reads fail with an `IndexerError` whose reason says why: `IndexerUnavailable`, `IndexerRateLimited`,
`IndexerBehind`, `IndexerUnsupported` (the indexer does not serve the read, its namespace or its chain),
`IndexerNotFound`, `IndexerRequestRejected` and `IndexerResponseInvalid`. Names of Linea Names and Celonames fail
with `IndexerUnsupported`: no indexer serves them.

Indexers disagree on some fields and lag the chain. For the current state of one name, read it on-chain with
`Name.get` and `Records.get`.

These examples need an indexer service. They are type-checked, but not run on the test devnet.
