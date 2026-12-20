---
"@ensforge/sdk": minor
---

Add the `MigrationError` family, part of `EnsforgeError`.

- `NotEligible` (`NOT_ELIGIBLE`) carries the name and its blockers.
- `AlreadyMigrated` (`ALREADY_MIGRATED`), `RecordsUnknown` (`RECORDS_UNKNOWN`), `NotLocked` (`NAME_NOT_LOCKED`) and `VerificationFailed` (`VERIFICATION_FAILED`) keep 1.2's codes.
- `VerificationFailed` lists each field the chain holds differently from the plan.

1.2's `MigrationError` with a `code` becomes `MigrationError` with a tagged `reason`.
