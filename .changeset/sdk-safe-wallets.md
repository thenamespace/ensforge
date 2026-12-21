---
"@ensforge/sdk": minor
---

`Write.send` supports Safe (multisig) accounts. A Safe's wallet answers a send with a `safeTxHash`, not a transaction: ensforge detects the Safe (`getThreshold` and `VERSION`), reports the step as `awaiting-signatures` with its `safeTxHash` and `threshold`, and follows the Safe's `ExecutionSuccess` and `ExecutionFailure` logs (Safe v1.3 and later) to the transaction that executed it. Bundles a Safe's wallet proposes as one Safe transaction are followed the same way.

- `send.Options.safeTimeout` sets how long the owners have to execute each Safe transaction. It defaults to a day. A timeout fails with `ChainError` `ReceiptTimeout`, which now names the `safeTxHash`.
- An execution whose calls failed rejects with the new `ChainError` `SafeExecutionFailed`.
- `Plan.Progress.safeTransactions` saves each Safe transaction its owners have not executed, so `Write.resume` waits for it instead of proposing it again.
- Calls from a Safe are sent without a gas limit, since the Safe's wallet sets the gas of the transaction that executes them.
