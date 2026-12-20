---
"@ensforge/sdk": minor
---

`Migration.migrate` copies a name's records to its new resolver, and fails closed when it cannot copy all of them.

- Records are read from the name's ENSv1 resolver itself: texts, addresses, the content hash, ABI, interface, data and `name` records, byte for byte. Resolvers from before ENSIP-7 (`content`) and ETH-only `addr(node)` resolvers are covered. An off-chain resolver is never read through its gateway.
- With an indexer, the keys it lists are copied. A key that cannot be copied, or a partial list, fails with `MigrationError` `RecordsUnknown` unless `allowIncompleteRecords`. Without an indexer it fails the same way, unless the name's `records` are given or `allowIncompleteRecords` copies the common keys.
- A large profile is split over gas-packed `records` steps.
- A resolver an interrupted migration deployed is reused only when it runs the PermissionedResolver implementation and every writer holds every role. Otherwise the name is `NotEligible` with `resolver-conflict`.
- A locked `cannotSetResolver` name gets PublicResolverV2 and its records after the transfer (`records-after`). For another owner it is `NotEligible` with `records-not-replayable`, unless `allowEmptyResolver`. `resume: true` with the name's `records` finishes an interrupted copy.
- `preserveManager` grants the ENSv1 manager `setResolver` on the name and the record roles on its new resolver.
- New plan warnings: `RECORDS_FROM_CUSTOM_RESOLVER`, `RECORDS_NOT_COPIED`, `RECORDS_MAY_BE_INCOMPLETE`, `RECORDS_READ_ONLY` and `MANAGER_NOT_PRESERVED`, as in 1.2.
