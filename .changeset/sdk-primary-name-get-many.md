---
"@ensforge/sdk": minor
---

`PrimaryName.getMany` reads the primary names of many addresses in both APIs. The answer has one entry per address, in order, with `null` for an address without a valid primary name. Invalid input fails with `InputError` before any request.
