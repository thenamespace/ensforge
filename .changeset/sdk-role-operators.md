---
"@ensforge/sdk": patch
---

`Role.revoke` now takes root roles from the owner of a migrated locked name's registry. Before, the transaction succeeded and changed nothing. Revoking them from an operator, which holds them only through its approval, is refused. `Role.grant` to an operator of the owner now warns that the name's token id changes.
