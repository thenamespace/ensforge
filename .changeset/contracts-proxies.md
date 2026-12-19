---
"@ensforge/contracts": minor
---

Add `VerifiableProxy` and `HcaSession`. `VerifiableProxy.predictAddress` computes the address of a VerifiableFactory proxy before it is deployed. `ownedResolverSalt`, `migrationUserRegistrySalt` and `hcaDeploymentSalt` derive the salts the ENS app uses. `HcaSession` builds the session approval an HCA owner signs, under the domain in `capabilities.hcaSessionDomain`: `SmartSessionEmissary` on mainnet and `ENS HCA Authorization` on Sepolia. `HcaSession` is unstable.
