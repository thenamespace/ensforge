# @ensforge/testing

## 1.3.1

### Patch Changes

- [#68](https://github.com/thenamespace/ensforge/pull/68) [`7336070`](https://github.com/thenamespace/ensforge/commit/73360705a8a76de394377def5d949000a8aaf560) Thanks [@envoy1084](https://github.com/envoy1084)! - Namespace's off-chain names on the devnet have a default EVM address, and one chain whose address lookup fails.
- Updated dependencies [[`5d8b5ed`](https://github.com/thenamespace/ensforge/commit/5d8b5ed5241ff82a76eb46fe66be37e878fa8342), [`fc15d8e`](https://github.com/thenamespace/ensforge/commit/fc15d8e532e29c8eb64596cbc42348b7ef6f307e), [`e934e20`](https://github.com/thenamespace/ensforge/commit/e934e20ef954e975f2ca71c950435989e9b03ac4), [`e934e20`](https://github.com/thenamespace/ensforge/commit/e934e20ef954e975f2ca71c950435989e9b03ac4), [`7336070`](https://github.com/thenamespace/ensforge/commit/73360705a8a76de394377def5d949000a8aaf560), [`322d465`](https://github.com/thenamespace/ensforge/commit/322d465782ddab1b8b25a05cadf933b6a0fe7b06), [`322d465`](https://github.com/thenamespace/ensforge/commit/322d465782ddab1b8b25a05cadf933b6a0fe7b06), [`322d465`](https://github.com/thenamespace/ensforge/commit/322d465782ddab1b8b25a05cadf933b6a0fe7b06), [`7336070`](https://github.com/thenamespace/ensforge/commit/73360705a8a76de394377def5d949000a8aaf560), [`e934e20`](https://github.com/thenamespace/ensforge/commit/e934e20ef954e975f2ca71c950435989e9b03ac4), [`65e7a75`](https://github.com/thenamespace/ensforge/commit/65e7a75bf14604dc751b49d0916127343464c0ad), [`e934e20`](https://github.com/thenamespace/ensforge/commit/e934e20ef954e975f2ca71c950435989e9b03ac4), [`e75440b`](https://github.com/thenamespace/ensforge/commit/e75440b92f0afa7eff8717992223c7b472a98f52), [`65e7a75`](https://github.com/thenamespace/ensforge/commit/65e7a75bf14604dc751b49d0916127343464c0ad), [`6fe75bd`](https://github.com/thenamespace/ensforge/commit/6fe75bdd57d5ac332c8a00f952219619d86102de), [`13c5d34`](https://github.com/thenamespace/ensforge/commit/13c5d34b3cdd251129f17c93cc1dc77b525a43c0), [`6fe75bd`](https://github.com/thenamespace/ensforge/commit/6fe75bdd57d5ac332c8a00f952219619d86102de), [`65e7a75`](https://github.com/thenamespace/ensforge/commit/65e7a75bf14604dc751b49d0916127343464c0ad), [`7336070`](https://github.com/thenamespace/ensforge/commit/73360705a8a76de394377def5d949000a8aaf560), [`df886a2`](https://github.com/thenamespace/ensforge/commit/df886a2dcc794993ab38979440f1e7b22b49d1c8), [`13c5d34`](https://github.com/thenamespace/ensforge/commit/13c5d34b3cdd251129f17c93cc1dc77b525a43c0), [`6fe75bd`](https://github.com/thenamespace/ensforge/commit/6fe75bdd57d5ac332c8a00f952219619d86102de), [`13c5d34`](https://github.com/thenamespace/ensforge/commit/13c5d34b3cdd251129f17c93cc1dc77b525a43c0), [`322d465`](https://github.com/thenamespace/ensforge/commit/322d465782ddab1b8b25a05cadf933b6a0fe7b06), [`13c5d34`](https://github.com/thenamespace/ensforge/commit/13c5d34b3cdd251129f17c93cc1dc77b525a43c0), [`6fe75bd`](https://github.com/thenamespace/ensforge/commit/6fe75bdd57d5ac332c8a00f952219619d86102de), [`df886a2`](https://github.com/thenamespace/ensforge/commit/df886a2dcc794993ab38979440f1e7b22b49d1c8)]:
  - @ensforge/sdk@1.3.1
  - @ensforge/contracts@1.3.1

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
