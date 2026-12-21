---
"@ensforge/contracts": minor
---

Rebuild the contracts package for 1.3.0. See the [upgrade guide](https://ensforge.com/docs/sdk/from-1-2#contracts).

- Every module is a namespace of the package root (`import { Abis } from "@ensforge/contracts"`) and a subpath
  (`@ensforge/contracts/Abis`). The `./shared`, `./v1`, `./v2`, `./v2/experimental/hca` and `./namespaces` subpaths
  are removed.
- `Abis` holds the ABIs of contracts-v2 v2.0.2 and ens-contracts v1.7.0, generated from their deployment records. ABI
  names drop the `…Abi` and `…V2Abi` suffixes. The HCA ABIs move into `Abis.v2`. `Abis.safe` holds the Safe v1.4.1
  ABIs.
- `Abis.v1.publicResolver` no longer has `data`, `setData` and `DataChanged`. Use `Abis.shared.dataResolver`.
- `InterfaceIds`, `Roles` and `Fuses` hold interface IDs, EnhancedAccessControl roles and NameWrapper fuses.
  `Roles.RegistryRole` and `Roles.ResolverRole` are role names, not role values.
- `Deployments.defineUnsafe` replaces `Deployments.define` and throws `InvalidProfileError`.
  `Deployments.issues(profile)` returns every problem without throwing. `Deployments.describe` names the role an
  address plays.
- `V1Contracts` gains a required `root`. `V2` gains a required `verifiableFactories` and the
  `wrapperRegistryMigratableChild` capability. Custom profiles need them.
- The Sepolia ENSv2 profile points at the contracts-v2 v2.0.2 redeploy of 2026-12-07. The mainnet DNS contracts point
  at ENS's redeploy.
- `VerifiableProxy` predicts VerifiableFactory proxy addresses. `HcaSession` builds the session approval an HCA owner
  signs.
- The `lockedMigrationRenewal` capability is removed. The Clave provider is `unavailable`.
