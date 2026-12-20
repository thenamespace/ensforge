---
"@ensforge/sdk": minor
---

Add the `Permission` module. It holds the permission engine that every write uses to refuse before signing.

- `Permission.check(ens, { name, operation, account? })` replaces `permission.check`. It answers `allowed`, `via`, `contract`, `resource` and `missing`. A refused answer carries the `AuthorizationError` that a write of the same operation fails with before signing.
- `Permission.get(ens, { name, account?, records? })` replaces `permission.get`. `can` lists every name operation, `records` follows the `Records.Selection` asked for, and `fuses` lists the burned NameWrapper fuses.
- `Permission.setRecordAccess({ name, grantee, records?, allowScopeWidening?, revoke? })` replaces `permission.setRecordAccess` and `permission.setRecordAccessSync`. Send it with `Write.send`.
- Operations are named for what they change. `createSubname` and `removeSubname` became `manageSubnames`, `setSubregistry` and `unregister`. `approve`, `clearRecord`, `unwrap` and `burnFuses` are new. A record is `{ record: "text", key }` instead of `{ setRecord: "text", key }`, and an address takes `coin`.
- The `anyone` authority is gone. `approved` now names a `.eth` second-level name's token-approved address only.
- PermissionedResolver roles cover every name on the resolver. A grant on one text key lets the grantee write that key for every name there.
