---
"@ensforge/contracts": patch
"@ensforge/sdk": patch
---

`Abis.shared.events` includes the `TextChanged(node, indexedKey, key)` event of the 2020 and older PublicResolvers, which carries no value. `Event.get`, `Event.watch` and `Name.watch` now see text changes on those resolvers.
