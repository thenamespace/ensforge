---
"@ensforge/sdk": minor
---

`Role` holds the ENSv2 registry and PermissionedResolver role tables and turns role names into bitmaps and back. Every helper takes the target whose table it reads, because registry and resolver roles share bit positions.

- `Role.from(names, target)` returns a `Result` and fails with `InputError` (`InvalidRoles`) for a name of the other table. `Role.fromUnsafe` throws it. Without a target, only `canName`, `upgrade` and their admin roles are accepted.
- `Role.has` is dual: `Role.has(bitmap, names, target)` and `Role.has(names, target)(bitmap)`. It no longer throws for unknown names.
- `Role.toNames(bitmap, target)` lists the roles a bitmap holds. `Role.all` is every role and admin role.
- `Role.admin(name)` names a role's admin role, such as `"setTextAdmin"`.
- `role.get`, `role.grant` and `role.revoke` are `Role.get`, `Role.grant` and `Role.revoke`. `Role.get` is typed by its target: `names` and `admin` list resolver roles for a resolver. The writes are `Write` constructors; the `…Sync` twins are gone.
- `Role.grant` and `Role.revoke` fail before signing when the sender lacks the admin roles (`AuthorizationError` `CannotGrantRoles`), when a role already has 15 holders, for the zero address, and for an expired name.
- Granting `renew` or `renewAdmin` on a name fails with `InvalidRoles` on a registry that checks `renew` at its root only (contracts-v2 v2.0.2). Grant it with `root: true`. Registries created on an earlier UserRegistry implementation still accept it on the name.
- Revoking `canTransferAdmin` from a name's holder still needs `allowIrreversible`. The plans warn `ROLE_ADMIN_LOCKOUT` and `TOKEN_ID_REGENERATED`; `TOKEN_ID_REGENERATED` now appears only when the role change regenerates the token.
- A PermissionedResolver's root roles cover every name on the resolver.
