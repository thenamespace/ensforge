---
"@ensforge/contracts": minor
---

The Sepolia ENSv2 profile points at the contracts-v2 v2.0.2 redeploy of 2026-12-07. Every address changes except the Universal Resolver proxy and the managed proxy behind it. Sepolia now has a `dns.temporaryRegistrar` and an `implementations.universalResolverV1`, and its capabilities match the redeployed contracts: errors are wrapped in `ResolutionError`, WrapperRegistry derives roles from fuses, locked migration sets the maximum expiry, user registries renew at their root only, and HCA sessions are signed under the `ENS HCA Authorization` domain.

The new `wrapperRegistryMigratableChild` capability says which locked NameWrapper children may migrate: `"emancipated"` on Sepolia, `"emancipated-with-v1-owner"` on mainnet.
