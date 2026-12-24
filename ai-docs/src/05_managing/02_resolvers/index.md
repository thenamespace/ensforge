---
title: "Changing resolvers"
description: "Pointing a name at a resolver with its records, deploying a PermissionedResolver, sharing records, and upgrading."
---

A name's resolver answers for its records. These writes change which resolver that is, and manage ENSv2's
PermissionedResolver.

- `Resolver.set` points a name at a resolver, `"default"` (ENSv1's public resolver, for ENSv1 names), or `null`.
  `records: "keep"` (the default) writes nothing, `"copy"` writes the current records on the new resolver first, and
  `"clear"` deletes the new resolver's records for the name first. Copy and clear go in the same step as the switch.
- A copy reads the keys an indexer lists, or only the common keys without one. When it cannot see every record it
  fails with `InputError` (`RecordsUnknown`) unless `allowIncompleteRecords`. `Resolver.getRecordCopy` shows what it
  would copy, and lists what it cannot write back in `notCopied`.
- `Resolver.deploy` deploys a PermissionedResolver. With `name`, it writes `records` while the resolver initializes
  and points the name at it. The signer, or `owner`, gets every role; `grants` add accounts. The address is in
  `plan.deploys` before sending.
- `Resolver.link` makes a name share another name's record set on the same PermissionedResolver. `to: null` gives it
  an empty record set of its own.
- `Resolver.upgrade` moves a PermissionedResolver to another implementation, the deployment's latest by default. It
  changes the resolver for every name on it.
- An address without code fails with `ResolverError` (`ResolverNotDeployed`) unless `allowNonContract`.
