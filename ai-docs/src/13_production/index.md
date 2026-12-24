## Running in production

- RPC: pass `transports` for every chain you read, the ENS chain and the L2s whose names you read (Base, OP Mainnet,
  Arbitrum, Linea, Scroll, Polygon, Celo, World Chain). A chain without one uses its public RPC, which is rate
  limited. `publicRpc: false` turns the fallback off: the ENS chain without a transport then makes `Ensforge.make`
  throw `ConfigError` (`ChainNotConfigured`). A strict read of a name on an L2 without a transport fails with the same
  error.
- Batching: concurrent contract reads on one chain share a multicall (`batch.multicall`, on by default, 16,384
  calldata bytes per batch, no wait). Make one client and share it, so reads share batches.
- CCIP-Read: on by default. `ccipRead.gatewayUrls` replaces the Universal Resolver's batch gateways. `ccipRead: false`
  turns off-chain lookups off; a read that needs one fails with `ConfigError` (`CcipReadDisabled`).
- Indexers: `Indexer` reads need `Ensforge.make({ indexer })`. `IndexerBigname.make()` serves mainnet and Sepolia,
  snapshots (`at`) and `safe`/`finalized` finality. `IndexerGoldsky.make()` serves mainnet's latest state and
  Basenames. `IndexerFallback.make([...])` asks the next indexer when one is unavailable, rate limiting, behind or
  does not serve the read.
- Caching: the sdk keeps no record cache. A client remembers where a name lives for a minute and forgets it after a
  write that touched the name. Cache answers in the application under `Ensforge.cacheKey(ens)`, and drop the names
  in `result.plan.touches` after `Write.send`. The key has the chain and its deployment, the signer's account, the
  indexer and the block tag, but not `transports`, `ccipRead` or `gateways`. It holds the indexer's whole `url`, so pass
  API keys in `headers`. `IndexerBigname.make({ cache: true })` revalidates indexer reads with
  ETags.
- Cancelling: Promise functions that make requests take `signal`. An aborted call rejects with `signal.reason` and stops its
  requests. In the Effect API, interrupt the fiber instead.
- Blocks: reads take `blockNumber` or `blockTag` (`"latest"`, `"safe"`, `"finalized"`, …). The client's `blockTag`
  sets the default. A block applies to the ENS chain: a name on an L2 is read at the L2's latest block, except with
  `blockNumber`, which keeps the read on the ENS chain. Writes are always planned at the latest block.
- Testing: run the app's tests on the ENS devnet of `@ensforge/testing`, with `DevnetClient.make(l1)` as the client.
