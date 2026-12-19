---
"@ensforge/contracts": minor
---

`Deployments` holds the deployment profiles of mainnet and Sepolia, the L2 namespaces, the off-chain providers and the L2 reverse registrars. The mainnet ENSv2 profile records contracts-v2 v2.0.2 as its release.

- `Deployments.issues(profile)` returns every problem in a profile without throwing.
- `Deployments.defineUnsafe(profile)` replaces `Deployments.define`. It throws `InvalidProfileError`, whose `_tag` is now `"InvalidProfileError"`. `Deployments.isInvalidProfileError` checks for it.
- The `Durin` deployment and the `V2Hca` contracts are stable.
