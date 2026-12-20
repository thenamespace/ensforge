---
"@ensforge/sdk": minor
---

Basenames and Linea names take resolver, TTL and subname writes on their L2 again, as in 1.2.

- `Resolver.set` and `Records.set({ resolver })` point the name at a resolver on its L2. `"default"` is the namespace's current resolver. Linea names take only Linea's PublicResolver: any other fails with `ConfigError` (`UnsupportedOnDeployment`).
- `Name.setTtl` sets the TTL on the L2.
- `Subname.create` creates a child on the L2 from its parent, with records. Linea children take `fuses` and `expiry`. `roles` and `emancipate`, and `fuses` and `expiry` on Basenames, fail with `ConfigError` (`UnsupportedOnDeployment`).
- Before signing, an account that does not own the name, and is not its operator, fails with `AuthorizationError` (`NotOwner`). A Linea name that burned the fuse guarding the change fails with `FuseBurned`.
- Names of other L2 namespaces fail with `NameError` (`NameExternal`).
