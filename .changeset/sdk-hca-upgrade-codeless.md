---
"@ensforge/sdk": patch
---

`Hca.getUpgrade` and `Hca.upgrade` report an implementation address without code as `not-approved`, instead of failing with `ConfigError`.
