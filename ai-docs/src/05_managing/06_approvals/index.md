---
title: "Approvals"
description: "Operators for all of an owner's names, the address approved for one name's token, and resolver delegates."
---

Three kinds of approval let another account act on a name. Each has a read and a write.

- An operator (`Approval.getOperator`, `Approval.setOperator`) acts for every name its owner holds on one contract:
  the ENSv1 registry, the `.eth` registrar, the NameWrapper, or an ENSv2 registry. With `name`, the contract is the one
  that holds that name. On an ENSv2 registry the operator gets every role the owner holds, and only
  `approved: false` takes them away.
- A token approval (`Approval.getToken`, `Approval.setToken`) is one address for one name's token: ENSv1 `.eth`
  second-level names, wrapped names and L2 names. Other names fail with `NameError` (`UnsupportedProtocol`).
- A delegate (`Approval.getDelegate`, `Approval.setDelegate`) writes one name's records on its PublicResolver. Only
  the owner the resolver checks may approve one, and the delegate loses access when the name changes hands. A
  PermissionedResolver has roles instead: use `Permission.setRecordAccess`.
