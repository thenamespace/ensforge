---
"@ensforge/sdk": patch
---

`PrimaryName.set` with `ensureForward: true` writes the missing address with `verify: false` too. `Name.transfer` with `records: "handover"` no longer removes the record roles of an operator that transfers a name to itself. `Name.setManager` refuses the zero address for a subname, which left the subname without an owner. `Registration.renew` and `getRenewalPrice` fail with `InputError` for an `until` that is not a bigint, and a client no longer keeps expired name locations in memory.
