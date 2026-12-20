---
"@ensforge/sdk": minor
---

`ContentHash` encodes and decodes TON content: `adnl://<64 hex digits>` (a TON site's ADNL address) and `tonstorage://<64 hex digits>` (a TON Storage bag ID), as ensjs 5.3 does. `ContentHash.Protocol` gains `adnl` and `tonstorage`, and `Records.get` reads these records instead of `null`.
