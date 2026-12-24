---
title: "Roles and permissions"
description: "Checking and explaining who may change a name, reading and granting ENSv2 roles, and record access."
---

`Permission` answers who may change a name and its records, with the rules every write runs before signing. `Role`
reads and changes the roles of ENSv2 registries and PermissionedResolvers.

- `Permission.check` answers one operation for one account: `allowed: true` with `via` (`"owner"`, `"operator"`,
  `"approved"`, `"delegate"` or `"roles"`), or `allowed: false` with the `AuthorizationError` a write would fail
  with. `Permission.get` answers every operation at once. Both need `account` on a client without a signer.
- `Permission.explain` lists every action that applies to a name, its rule, and the accounts that may perform it.
  With an indexer, operators and role holders are listed too.
- `Role.get` reads an account's roles on a name's token or at a contract's root, as role names. `Role.from`,
  `Role.has` and `Role.toNames` convert between names and bitmaps. Registry and resolver roles share bits, so each
  takes the target whose table it reads.
- `Role.grant` and `Role.revoke` change roles. The signer needs each role's admin role: otherwise
  `AuthorizationError` (`CannotGrantRoles`). A change that gives the name's token a new id warns
  `TOKEN_ID_REGENERATED`; a revoke that leaves an admin role without holders warns `ROLE_ADMIN_LOCKOUT`.
- An operator acts with the owner's roles. `Role.revoke` does not take those away: revoke the approval with
  `Approval.setOperator`.
- `Permission.setRecordAccess` gives an account access to some records on any resolver: setter roles on a
  PermissionedResolver, or a delegate on a PublicResolver. Access wider than the records named needs
  `allowScopeWidening: true`.
- PermissionedResolver roles are not per name: a role on the `url` key covers `url` for every name on that resolver.
