---
"@ensforge/sdk": patch
---

`Write.resume` no longer sends a step again when the wallet sped up its transaction. A transaction that lands as a speed-up is saved in the plan's progress under the replacement's hash, and `Write.send` returns that hash. Before, the progress kept the original hash, which the node forgets, so resuming sent the step a second time.
