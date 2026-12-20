---
"@ensforge/sdk": minor
---

`PrimaryName.set` is a write that sets or clears a primary name. Send it with `Write.send`. It replaces 1.2's `primaryName.set` and `primaryName.setSync`.

- `coin` picks the record: Ethereum's by default, `"default"` for every EVM chain, `"all"` to set the default and clear Ethereum's, or an L2 such as `{ chainId: 8453 }`.
- An L2's primary name is set on the L2. The wallet is asked to switch chains.
- `address` names another account the signer may name, such as a contract it owns. Otherwise it fails with `AuthorizationError` (`NotApproved`) before sending.
- A contract's ENSv2 ContractNamer names it through the ENSv2 `ReverseRegistrarAdapter`. The plan has one step of two calls: the adapter's `claim`, then the resolver's `setName`.
- It checks that the name resolves back to the address, and fails with `ResolverError` (`PrimaryNameMismatch`) otherwise. `verify: false` skips the check. `ensureForward: true` writes the missing address first.
- A name that is not normalized, or has an encoded label, fails with `InputError` (`InvalidName`). 1.2 normalized it.
- `PrimaryName.set({ claim, signature })` relays a signed claim on one of its chains.

`PrimaryName.signClaim` replaces 1.2's `primaryName.signClaim`. It signs a claim for one or more L2s and sends no transaction. `chainIds` must be in ascending order, and `expiresIn` at most one hour.
