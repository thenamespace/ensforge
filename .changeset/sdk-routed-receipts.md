---
"@ensforge/sdk": patch
---

A write sent with `via` now honors `timeout`: a step still pending after it fails with `ReceiptTimeout`. Without `timeout`, an execution the owner's wallet sends waits as long as a write without `via` does. If the owner speeds the transaction up in the wallet, `Hca.route()` follows the replacement instead of waiting for the old hash forever, and a cancelled one fails with `TransactionReplaced`.
