---
"@ensforge/sdk": minor
---

Size, order, resume and verify `Migration.migrate` plans.

- Steps keep 1.2's ids: `delegate`, `setup`, `subnames`, `records`, `migrate` and `migrate-children-N` by depth, `wrapped-subnames`, `records-after`, `undelegate` and `manager`. A step over 15M gas splits into `<id>-2`, `<id>-3`.
- Each step carries its gas limit in `Plan.Step.gas`. A batched NameWrapper transfer moves at most 18 tokens, so a locked name's WrapperRegistry deployment fits its limit. 1.2 moved up to 57.
- Names in grace are renewed first when `renew` is given.
- New plan warnings `NOT_ATOMIC` and `RECORDS_AFTER_MIGRATION`, as in 1.2.
- `resume: true` plans only what an interrupted migration left. When nothing is left it fails with `MigrationError` (`AlreadyMigrated`).
- `Write.send` reads every name back after the last step and fails with `MigrationError` (`VerificationFailed`) when one differs. Each difference is `{ name, field, expected, actual }`. In 1.2 `migrateSync` did this, with strings.
- A locked-only controller refusing a name fails with `MigrationError` (`NotLocked`). MigrationHelper refusing a child whose parent has not migrated fails with `NotEligible`.
