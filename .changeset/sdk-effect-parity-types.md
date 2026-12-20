---
"@ensforge/sdk": minor
---

The Effect API now exports every type the Promise API does.

- `Plan` adds `Touches`, `Precondition`, `OffchainWrite` and `WarningCode`. `Indexer` adds `StrictOption` and `ContractInput`. `Wagmi` adds `Config`. `HcaExecutor` adds `RhinestoneSdk` and `RhinestoneAccount`.
- `HcaExecutor.Capabilities`, `Request` and `QuotedRefund` moved into `HcaExecutor.HcaExecutor`, with `Error`, as in the Promise API.
