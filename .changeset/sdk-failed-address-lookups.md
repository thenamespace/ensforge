---
"@ensforge/sdk": patch
---

`Records.getAddress` and `Records.get` no longer answer with the default EVM address when a gateway fails to look up the chain's own address. `getAddress` fails with the gateway's error. `get` returns `null` for that chain, or fails with `strict`. A strict `get` now fails whenever the lookup of a selected record failed, instead of returning `null` for it. Primary name checks fail with the gateway's error too, instead of saying that the name does not resolve back.
