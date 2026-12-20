---
"@ensforge/sdk": patch
---

`Event.get` and `Event.watch` read an ENSv1 name's record events from every resolver the range sets for it, not only its current one. Records on a resolver the name left, cleared or migrated away from stay in its history.
