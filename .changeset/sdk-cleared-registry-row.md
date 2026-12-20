---
"@ensforge/sdk": patch
---

`Name.get` reports the resolver of an ENSv1 name whose registry owner was cleared. The record still exists and its resolver still serves it. ENSv1 records retired by migration still read without one.
