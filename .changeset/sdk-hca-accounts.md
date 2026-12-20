---
"@ensforge/sdk": minor
---

HCA accounts and their governance move from `@ensforge/hca` into `@ensforge/sdk`, with the `HcaError` family.

- `Hca.get`, `Hca.verify`, `Hca.predictAddress`, `Hca.getDeposit` and `Hca.getUpgrade` replace `hca.get`, `hca.verify`, `hca.predictAddress`, `hca.getDeposit` and `hca.getUpgrade`. They take `{ address?, owner? }`; without either they read the client's account's HCA.
- `Hca.Account` is a Schema class. `Hca.getUpgrade` returns `{ allowed, current, reason }`, where `reason` is `"approved"`, `"not-approved"`, `"same"` or `null`.
- `Hca.predictAddress` derives the address through the HCA factory's own VerifiableFactory (`Deployments.V2.verifiableFactories.hcas`), not the deployment's general one.
- `Hca.verify` takes an account's implementation from its VerifiableFactory, never from the account itself.
- `Hca.deploy()`, `Hca.upgrade({ implementation })`, `Hca.addDeposit({ amount, address? })` and `Hca.withdrawDeposit({ to, amount })` are writes. They replace the 1.2 actions and their `…Sync` twins. `Hca.deploy` returns the HCA's address. `Hca.withdrawDeposit` deploys an undeployed HCA first. `Hca.upgrade` fails with `HcaError` `HcaUpgradeNotAllowed` before sending.
- `HcaGovernance.get` replaces `hcaAdmin.getGovernance`; its `factoryOwner` is now `owner`. `HcaGovernance.setDeploymentApproval` and `setUpgradeApproval` keep their names. `HcaGovernance.grantRoles`, `revokeRoles`, `transfer` and `renounce` replace `grantUpgradeSetRoles`, `revokeUpgradeSetRoles`, `transferGovernance` and `renounceGovernance`. Roles are names (`"approve"`, `"canName"` and their admin roles) or a bitmap, and `revokeRoles` takes `holder`.
- Governance writes check the signer's authority before sending: `AuthorizationError` `NotOwner` for the factory, `MissingRoles` or `CannotGrantRoles` for the upgrade set.
- `HcaError` is part of `EnsforgeError`. Its reasons keep 1.2's codes: `HcaUnavailable`, `HcaNotVerified`, `HcaExecutorUnsupported`, `HcaActionNotAllowed`, `HcaSessionInvalid`, `HcaBundlerRejected`, `HcaPaymasterRejected`, `HcaExecutionFailed`, `HcaExecutionTimeout`, `HcaUpgradeNotAllowed`, `HcaSdkUnsupported` and `HcaRouteRejected`.
- A VerifiableFactory `InitializationFailed` revert during an HCA deployment (contracts-v2 #508) fails with `HcaError` `HcaNotVerified`. Elsewhere it stays `ChainError` `ContractReverted`.
- `Plan.Deployment` gains the `"hca"` contract.
