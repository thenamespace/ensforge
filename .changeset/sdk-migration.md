---
"@ensforge/sdk": minor
---

Add the `Migration` module: ENSv1 to ENSv2 migration, in both APIs.

- `Migration.get` reads whether a name can migrate: its status, route, blockers, holder, resolver plan and ENSv2 state after. With an indexer it also lists the subnames and record keys a migration carries over.
- `Migration.migrate` is a write constructor, sent with `Write.send`. It checks every name before signing.
- Blockers now include `resolver-conflict`, `registry-conflict` and `subnames-left-behind`. 1.2 put the first two outside the `Blocker` type, and free-form subname reasons in the list.
- A locked child's parent registry is checked against the WrapperRegistry its migration created, predicted through the factory of the contract that deploys it.
- An emancipated child is migratable from its fuses alone, as contracts-v2 v2.0.2 rules.
- Subnames at any depth are recreated as in 1.2: each keeps its ENSv1 holder and resolver, in a UserRegistry its holder owns, or in a locked name's WrapperRegistry. A detached child gets a registry of its own.
- An unwrapped child that still has `parentCannotControl` in the NameWrapper is left behind with a reason until its NameWrapper expiry. It is never registered, which the WrapperRegistry would refuse.
- A subname known only by its labelhash is left behind with a reason. Listed by its labelhash in `subnames`, it fails as an invalid name.
- New plan warnings: `SUBNAMES_NOT_RECREATED`, `SUBNAMES_MIGRATE_SEPARATELY` and `SUBNAME_EXPIRY_EXTENDED`, with 1.2's codes.
- A locked child that may extend its expiry gets `uint64.max` as its ENSv2 expiry. The renew role branch for older builds is gone.

1.2's `migration.get`, `migration.migrate` and `migration.migrateSync` become `Migration.get`, and `Migration.migrate` sent with `Write.send`, which waits for the receipts. A migration prepared by 1.2 cannot be resumed from its plan: plan it again with `resume: true`.
