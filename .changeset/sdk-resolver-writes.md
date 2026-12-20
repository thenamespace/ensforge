---
"@ensforge/sdk": minor
---

`Resolver.set`, `Resolver.link`, `Resolver.deploy` and `Resolver.upgrade` are writes. Each returns a `Write` you send with `Write.send`, and both APIs share the same constructors.

- `resolver.create` is now `Resolver.deploy`. Its result's `value` is `{ resolver }`, the new resolver's address.
- The `…Sync` twins are removed. `Write.send` waits for the receipts.
- `Resolver.deploy` grants every role (`Role.all`) to the resolver's owner, not only the roles defined today.
- Through `via`, the route's account deploys the resolver. It and the signer both get every role.
- A link target without records, and an upgrade to the implementation the resolver already runs, fail with `InputError` (`InvalidArgument`).
