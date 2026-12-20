---
"@ensforge/sdk": minor
---

Add `Ensforge.cacheKey` and `Write.key`, in both APIs.

- `Ensforge.cacheKey(ens)` returns `<chainId>:<account>:<indexer>`. It changes when the chain, the signer's account or the indexer does, so caches never mix two accounts' answers. It follows a wallet getter that switches accounts from the next write on.
- `Write.key(write)` names a write by its operation and options. Writes made with equal options have equal keys, whatever their field order.
