---
"@ensforge/sdk": patch
---

An ABI record in CBOR nested deeper than 64 levels reads as its raw bytes, as other malformed ABI records do. Before, a deeply nested record overflowed the stack and failed the whole `Records.get` with a defect.
