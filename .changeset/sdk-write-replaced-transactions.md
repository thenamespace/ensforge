---
"@ensforge/sdk": patch
---

`Write.send` fails with `ChainError` `TransactionReplaced` when the wallet cancels a step's transaction or replaces it with other calls. Before, the replacement's receipt confirmed the step although its calls never ran. A speed-up that only changes the fees still confirms the step.
