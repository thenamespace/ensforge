---
"@ensforge/sdk": patch
---

Record writes and copies no longer lose or misplace data:

- `Records.set` refuses to switch to a resolver that takes its writes on another chain. It used to plan the switch on that chain too.
- `Records.set`, `PrimaryName.set` with `ensureForward` and `Name.transfer` with a new ETH address warn with `RECORDS_NOT_COPIED` when a name's first records on a PermissionedResolver hide the resolver's default ones.
- `Resolver.set` with `records: "copy"` no longer writes the default EVM address on every chain that only falls back to it. A zero address that keeps a chain off the default is copied.
- A copy lists content hashes and addresses it cannot write back in `notCopied`, instead of failing with `InvalidContentHash` or `InvalidAddress`.
- `Dns.claim` keeps the resolver of a name the sender already owns, unless `resolver` is given.
- `Records.set` and `Records.validate` refuse hex that is not whole bytes, and one coin given twice with different values.
