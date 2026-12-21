---
"@ensforge/sdk": minor
---

Add `Indexer.waitForBlock(ens, { blockNumber, chainId?, timeout? })`: it waits until the indexer has indexed a block, such as a write's receipt block, and fails with `IndexerError` (`IndexerBehind`) after `timeout` (a minute by default).
