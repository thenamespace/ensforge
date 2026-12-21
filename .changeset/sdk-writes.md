---
"@ensforge/sdk": minor
---

`Write` and `Plan` replace the write actions' `…Sync` variants and the `plan.*` actions.

- `Write.send(ens, write)` plans, simulates and sends a write, a tuple of writes merged into one plan, or a plan. It waits for the receipts unless `confirmations` is `0`, and returns the write's `value` with the hashes and receipts.
- `Write.prepare`, `Write.simulate`, `Write.estimateGas` and `Write.resume` replace `prepare…`, `simulate…`, `estimate…` and `plan.resume`.
- `Write.fromCalls` sends arbitrary contract calls through the same pipeline.
- `Plan.toJson`, `Plan.fromJson` and `Plan.progressFromJson` replace `Plan.serialize`, `Plan.deserialize` and `Plan.deserializeRecord`, and check the shape they read. The readers return a `Result`; `Plan.fromJsonUnsafe` and `Plan.progressFromJsonUnsafe` throw. `Plan.merge` returns a `Result` too, and `Plan.mergeUnsafe` throws. `Plan.Record` is renamed `Plan.Progress`.
- Wallet batches (EIP-5792), paymasters and routes return in a later 1.3.0 release.
