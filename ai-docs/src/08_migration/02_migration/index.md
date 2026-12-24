---
title: "Migrating names to ENSv2"
description: "Whether a name can migrate and what blocks it, planning a migration with its records, and resuming one."
---

The `Migration` module moves ENSv1 `.eth` names to ENSv2 with their resolver, records and subnames.

- `Migration.get(ens, { name })` reads `status` (`eligible`, `blocked`, `migrated` or `not-required`), the
  `blockers`, the `route` and the name's ENSv2 state `after`.
- `Migration.migrate({ names })` is the write. Before signing, it rejects a name that cannot migrate with
  `MigrationError` (`NotEligible`), naming its blockers. An empty `names` or a malformed `owner` or `resolver` fails with
  `InputError`, and a resolver without code with `ResolverError` (`ResolverNotDeployed`).
- `resolver` is `"new"` by default: a new resolver with the name's records copied. `"keep"` keeps the current one.
- Records fail closed. Without an indexer, pass `records`, or `allowIncompleteRecords`; otherwise the write rejects
  with `MigrationError` (`RecordsUnknown`).
- The transfer to ENSv2 cannot be undone. An interrupted migration finishes with `resume: true`.
- The value lists each migrated name with its ENSv2 owner, registry and resolver, and the subnames left behind.
