---
"@ensforge/sdk": minor
---

Basenames and Linea names take resolver, TTL, transfer, subname and approval writes on their L2 again, as in 1.2.

- `Resolver.set` and `Records.set({ resolver })` point the name at a resolver on its L2. `"default"` is the namespace's current resolver. Linea names take only Linea's PublicResolver: any other fails with `ConfigError` (`UnsupportedOnDeployment`).
- `Name.setTtl` sets the TTL on the L2.
- `Name.transfer` moves the name on the L2. A Basenames second-level name moves its BaseRegistrar token and, unless `role: "registrant"`, its registry record too. A Basenames subname moves its registry record, and a Linea name its NameWrapper token. `unsafe`, `delegates: "revoke"` and `records: "handover"` fail with `ConfigError` (`UnsupportedOnDeployment`).
- `Subname.create` creates a child on the L2 from its parent, with records. Linea children take `fuses` and `expiry`. `roles` and `emancipate`, and `fuses` and `expiry` on Basenames, fail with `ConfigError` (`UnsupportedOnDeployment`).
- `Subname.update` changes a child's owner, resolver or expiry on the L2, as its holder or else as its parent. `Subname.remove` clears it, as its parent or else as its holder.
- `Approval.setOperator`, `Approval.setToken` and `Approval.setDelegate` approve on the L2.
- Before signing, an account that does not own the name, and is not its operator, fails with `AuthorizationError` (`NotOwner`). A Linea name that burned the fuse guarding the change fails with `FuseBurned`.
- Names of other L2 namespaces fail with `NameError` (`NameExternal`).
