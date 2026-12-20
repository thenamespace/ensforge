---
"@ensforge/sdk": patch
---

`Resolver.get` reports `authorization: "none"` for ENSv2's PublicResolver on a name the NameWrapper does not know. That resolver authorizes writes through the NameWrapper, so nobody can write such a name's records.
