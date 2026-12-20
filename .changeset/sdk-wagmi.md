---
"@ensforge/sdk": minor
---

Add `@ensforge/sdk/Wagmi` and `@ensforge/sdk/effect/Wagmi`, which make a client from a wagmi 3 config.

- `Wagmi.fromConfig(config, options)` replaces 1.2's `Ensforge.fromWagmi` from `@ensforge/sdk/wagmi`. The Effect module adds `fromConfig` and `layer`.
- Reads use wagmi's client of each chain. Writes use the wallet connected when they run. With no wallet connected, writes fail with `WalletError` (`WalletNotConfigured`).
- `ens.account` and `Ensforge.cacheKey` follow the connected account, so plans and caches follow account switches.
- `wagmi` is an optional peer dependency (`>=3.0.0 <4`). 1.2 also took wagmi 2: with wagmi 2, pass its viem clients to `Ensforge.fromViem`. The modules are not in the barrels.
- `Wagmi.Config` names the config `fromConfig` takes. It comes from `wagmi/actions`, so type checks never load wagmi's React types.
- Sending no longer fails when a wallet's `wallet_getCapabilities` answer lists only other chains. It sends without bundles.
