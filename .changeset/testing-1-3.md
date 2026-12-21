---
"@ensforge/testing": minor
---

Add `@ensforge/testing`: ENS on a local devnet for your app's tests. Its API is unstable and can change in any
release.

- `EnsDevnet` declares the `Mainnet`, `Sepolia`, `V1Live` and `L2` devnets. They deploy ENSv1, the NameWrapper, ENSv2,
  resolvers and the CCIP-Read gateways from the real contracts, and seed every fixture.
- `Accounts` holds the dev accounts. `Fixtures` selects seeded name states with `byId`, `forCase`, `where` and `one`.
- `DevnetClient` makes an ensforge client on a devnet chain.
- `NameArbitrary` generates valid names, normalization pairs and edge-case labels.
