---
"@ensforge/sdk": patch
---

Stop polling for a transaction's receipt when a send is aborted through `signal`, or interrupted in the Effect API. This needs viem 2.57.18 or later: earlier versions of its `waitForTransactionReceipt` take no signal.
