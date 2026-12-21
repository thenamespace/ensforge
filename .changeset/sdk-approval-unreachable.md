---
"@ensforge/sdk": patch
---

`Approval.setToken` and `Approval.setOperator` with a name accept an ENSv1 name that ENSv2 resolution no longer reaches. Its owner still holds it, as `Name.transfer` already allows.
