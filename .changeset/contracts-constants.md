---
"@ensforge/contracts": minor
---

`InterfaceIds`, `Roles` and `Fuses` hold the ERC-165 interface IDs, EnhancedAccessControl roles and NameWrapper fuses, checked against contracts-v2 v2.0.2 and ens-contracts v1.7.0.

- `Roles.resolverResource` replaces `permissionedResolverResource` from `@ensforge/contracts/v2`.
- `Fuses.nameWrapper` and `Fuses.Fuse` replace `nameWrapperFuses` and `NameWrapperFuse` from `@ensforge/contracts/v1`.
- `Roles.RegistryRole` and `Roles.ResolverRole` are now role names (`"setResolver"`), not role values.
