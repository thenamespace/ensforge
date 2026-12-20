---
"@ensforge/sdk": minor
---

`PrimaryName.get` reads the primary name of an address (ENSIP-19) in both APIs. It replaces `getPrimaryName` and `getName`.

- The name counts only when it resolves back to the address. `verify: false` returns the stored name unchecked.
- `coin` selects the chain: Ethereum by default, any EVM chain, or `"default"`. A chain without its own primary name falls back to the default one.
- An L2 with ENS's `L2ReverseRegistrar` is read on the L2 when the client has a transport for it, and through Ethereum otherwise.
- It returns `null` when there is no valid primary name. With `strict` it fails with `ResolverError` (`PrimaryNameNotSet`, `PrimaryNameMismatch`) or `InputError` (`InvalidName`).
- A stored name that is not normalized counts as no primary name.
- `ResolverError` (`ResolverNotDeployed`) gains `ensName`, the name whose resolver it is, when the revert names it.
