---
"@ensforge/sdk": patch
---

Fix how clients work with wallets, caches and retries.

- `Wagmi.fromConfig` asks a wallet on a chain the wagmi config does not list to switch, instead of failing every write.
- `Ensforge.cacheKey` includes a custom deployment and a block tag other than `latest`, so clients that answer differently no longer share cached reads. Keys of clients with the built-in deployment at `latest` are unchanged.
- `Ensforge.fromViem` and `Wagmi.fromConfig` leave retries to the viem client they wrap, instead of retrying its retries. `Ensforge.fromViem` keeps `ccipRead: false`.
- Contract errors and indexer error codes named like a built-in object property, such as `constructor`, no longer throw a `TypeError`.
- Errors redact API keys that contain dots, and printing an indexer redacts the keys in its URL.
