---
"@ensforge/sdk": minor
---

`Name` holds the name helpers, the same values in both APIs. Each helper that can fail comes as a pair: `Name.normalize` returns a `Result`, and `Name.normalizeUnsafe` throws its `InputError` (`InvalidName`).

- `normalize`, `namehash`, `labelhash`, `dnsEncode`, `dnsDecode`, `parse` and `toTokenId` return a `Result`. Their `…Unsafe` twins replace the 1.2 functions, which threw.
- `Name.getParent(name)` is removed: use `Name.parseUnsafe(name).parent`.
- `Name.Normalized`, the schema of normalized names, moves into `Name`. Its brand is still `"ens/NormalizedName"`.
