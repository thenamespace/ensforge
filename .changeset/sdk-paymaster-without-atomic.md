---
"@ensforge/sdk": patch
---

`Write.send` with a `paymaster` works with a wallet that reports `paymasterService` but not atomic bundles. Each step goes as a bundle of its own, and `forceAtomic` is asked only for several calls on a wallet that sends atomic bundles. Before, every sponsored bundle asked for atomicity, so such a wallet refused it. A step that must land as one batch now fails with `WalletBatchUnsupported` before the wallet is asked.

A bundle the wallet reports partly landed (EIP-5792 status 600) now fails with the new `ChainError` reason `BundlePartiallyLanded` (code `BUNDLE_PARTIALLY_LANDED`), whose `hashes` are the transactions that landed. Before, it failed as `TransactionReverted` with the hash of a call that succeeded. `Write.resume` fails the same way and never sends a landed call again.
