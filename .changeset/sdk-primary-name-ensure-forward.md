---
"@ensforge/sdk": patch
---

`PrimaryName.set` with `ensureForward: true` writes the missing address of an ENSv2 name through its PermissionedResolver's `setAddress(bytes,uint256,bytes)`. It sent the node-keyed `setAddr`, which a PermissionedResolver reverts.
