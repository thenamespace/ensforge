---
"@ensforge/sdk": minor
---

Celonames, Durin and Namespace names now move and approve their registry's ERC-721 token on their L2.

- `Name.transfer` moves the token, sent by its holder, an operator or its approved address. Anyone else fails with `AuthorizationError` (`NotOwner`) before signing.
- `Approval.setToken` approves an address for the token.
- `Subname.update` and `Subname.remove` on these names fail with `NameError` (`NameExternal`) naming the L2, as `Subname.create`, `Resolver.set` and `Name.setTtl` already did. Before, a subname under a parent in ENS's registries failed with `NameNotRegistered`.
