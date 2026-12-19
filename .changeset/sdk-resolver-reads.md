---
"@ensforge/sdk": minor
---

`Resolver.get`, `Resolver.getLink` and `Resolver.resolve` read resolvers in both APIs.

- `Resolver.get` describes the resolver that serves a name: its kind, who may write to it, its profiles and record version. `Resolver.Info` gains `chainId`, the chain the resolver is on, so an L2 name's resolver is described on its L2.
- `Resolver.getLink` returns `null` without a PermissionedResolver or a record set, and fails with `ResolverError` only with `strict`. In 1.2 it always failed without a resolver.
- `Resolver.resolve` sends any resolver call through the Universal Resolver and returns the raw answer.
