---
"@ensforge/sdk": patch
---

A write sent through `Hca.route()` with its own `account` is signed by that account. Executions, UserOperations and token permits were signed by the client's account instead, and failed for a client without a wallet. The `walletClient` a `Write.via` route receives now signs as the call's account too.
