---
"@ensforge/sdk": minor
---

`Role` holds the ENSv2 registry and PermissionedResolver role tables and turns role names into bitmaps and back. Every helper takes the target whose table it reads, because registry and resolver roles share bit positions.

- `Role.from(names, target)` returns a `Result` and fails with `InputError` (`InvalidRoles`) for a name of the other table. `Role.fromUnsafe` throws it. Without a target, only `canName`, `upgrade` and their admin roles are accepted.
- `Role.has` is dual: `Role.has(bitmap, names, target)` and `Role.has(names, target)(bitmap)`. It no longer throws for unknown names.
- `Role.toNames(bitmap, target)` lists the roles a bitmap holds. `Role.all` is every role and admin role.
