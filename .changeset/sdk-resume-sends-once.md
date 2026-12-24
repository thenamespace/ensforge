---
"@ensforge/sdk": patch
---

Resuming a write no longer sends again what is already on its way. A step whose transaction, bundle, Safe proposal or
relayed request is still pending is waited for, and a failed read of its state fails the resume instead of sending the
step a second time. A transaction the wallet replaced is saved under its new hash. A wallet's answer that arrives after
a send was aborted is saved in the plan storage, and a resume uses the newest progress the storage holds. A send fails
when the RPC cannot tell whether the signer is a Safe. A bundle's status is polled again after a failed read, until
`timeout`.
