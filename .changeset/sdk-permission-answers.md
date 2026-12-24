---
"@ensforge/sdk": patch
---

`Permission.get` and `Permission.explain` now answer for the right coin when `addresses` mixes symbols and coin types. A wrapped `.eth` name that was renewed without the NameWrapper is reported as not changeable until `Wrapper.sync`, instead of failing at send. `Permission.setRecordAccess` refuses an empty selection of records.
