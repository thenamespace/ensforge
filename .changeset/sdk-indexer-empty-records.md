---
"@ensforge/sdk": patch
---

`Indexer.getRecords` and the records of indexed names leave out records with an empty value, as `Records.get` reads them. bigname keeps a deleted record's key with an empty value; its raw answer stays in `answers`.
