---
"@ensforge/sdk": minor
---

`Resolver.set` takes `records: "keep" | "copy" | "clear"`. With `"copy"` it writes the name's records on the new resolver, then switches the name to it in the same step, so the name never resolves to an empty profile. With `"clear"` it deletes the new resolver's records for the name first. `"keep"`, the default, only switches.

- The copy reads the keys the indexer lists from the current resolver itself, never through a gateway. It fails with `InputError` (`RecordsUnknown`) when it would leave records behind, such as off-chain records or keys no indexer lists, unless `allowIncompleteRecords` is set.
- `Resolver.getRecordCopy` reads what a copy would write, the keys it would leave behind, and whether it sees every record.
- `Records.set` with `resolver` now fails with `InputError` (`InvalidArgument`) instead of `InvalidRecordValue` when the name already uses that resolver and there is nothing to write.
