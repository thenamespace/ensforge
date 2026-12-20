---
"@ensforge/sdk": patch
---

A routed `Records.set` (`Write.via`, such as `Hca.route()`) checks before signing that the route's account may write the records, as every other write does. Before, it checked the signer: a write the HCA could make was refused, and one it could not make reverted on chain.
