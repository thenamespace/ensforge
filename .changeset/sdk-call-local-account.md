---
"@ensforge/sdk": patch
---

A write sent with a local `account` signs with it through the chain's transport when the client has no wallet, instead of failing with `WalletNotConfigured`.
