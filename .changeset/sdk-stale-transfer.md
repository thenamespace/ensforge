---
"@ensforge/sdk": patch
---

`Name.transfer` of an ENSv2 name fails with `PlanError` (`PlanStale`) when the name's token id changed after the plan was prepared, as a role grant or revoke does. This now holds for the `unsafeTransfer` a name whose roles other accounts hold uses, not only for `safeTransferFrom`. It failed with `AuthorizationError` (`NotApproved`) before.
