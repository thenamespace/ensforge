---
"@ensforge/testing": minor
---

`@ensforge/testing` is new. It runs ENS on a local devnet for app tests, with the setup ensforge's own tests use.

- `EnsDevnet`: the `Mainnet`, `Sepolia`, `V1Live` and `L2` declarations for the `devnet` package and its Vitest plugin. They deploy ENSv1, the NameWrapper, ENSv2, resolvers and the CCIP-Read gateways from the real contracts, and seed every fixture. `Indexed` is `Mainnet` on chain id 1, for tests with an indexer.
- `Accounts`: the dev accounts the fixtures own names with.
- `Fixtures`: the seeded name states, selected with `byId`, `forCase`, `where` and `one`.
- `DevnetClient`: an ensforge client on a devnet chain, as a Promise client (`make`) or a layer (`layer`).
- `NameArbitrary`: `effect/Arbitrary` generators of valid names, normalization pairs, encoded labels and edge-case labels.
- `DevnetContracts`: the types of the contracts each setup module deploys.
