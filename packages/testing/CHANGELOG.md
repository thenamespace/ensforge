# @ensforge/testing

## 1.3.0

### Minor Changes

- [#65](https://github.com/thenamespace/ensforge/pull/65) [`67aed8a`](https://github.com/thenamespace/ensforge/commit/67aed8a84285dc4a4d2aa6eb71db5552f8feb04e) Thanks [@envoy1084](https://github.com/envoy1084)! - Add `@ensforge/testing`: ENS on a local devnet for your app's tests. Its API is unstable and can change in any
  release.
  
  - `EnsDevnet` declares the `Mainnet`, `Sepolia`, `V1Live` and `L2` devnets. They deploy ENSv1, the NameWrapper, ENSv2,
    resolvers and the CCIP-Read gateways from the real contracts, and seed every fixture.
  - `Accounts` holds the dev accounts. `Fixtures` selects seeded name states with `byId`, `forCase`, `where` and `one`.
  - `DevnetClient` makes an ensforge client on a devnet chain.
  - `NameArbitrary` generates valid names, normalization pairs and edge-case labels.

### Patch Changes

- Updated dependencies [[`67aed8a`](https://github.com/thenamespace/ensforge/commit/67aed8a84285dc4a4d2aa6eb71db5552f8feb04e), [`67aed8a`](https://github.com/thenamespace/ensforge/commit/67aed8a84285dc4a4d2aa6eb71db5552f8feb04e)]:
  - @ensforge/contracts@1.3.0
  - @ensforge/sdk@1.3.0
