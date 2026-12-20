---
"@ensforge/sdk": patch
---

`Event.get` now finds the `NameRenewed` event of ENSv2's renewer for ENSv1 names, with the payment, and the `ExpiryUpdated` events of an ENSv1 name's ENSv2 reservation. Before, a renewal of a name that never migrated showed only its ENSv1 registrar events.
