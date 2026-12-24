---
"@ensforge/sdk": patch
---

Report transfers of wrapped names. `Event.get`, `Event.watch` and `Name.watch` missed every NameWrapper transfer, so a watch kept showing the old owner. They also report the approvals an owner gives on the ENSv1 public resolver, as `permission_changed`. Over more than 5,000 blocks, only the transfers to or from the name's current holder are read.
