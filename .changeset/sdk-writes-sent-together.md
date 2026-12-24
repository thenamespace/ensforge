---
"@ensforge/sdk": patch
---

Fix writes of one `Write.send` or `Write.prepare` array that touch the same name. Each was planned as if the writes before it did not exist, so some landed in the wrong place without an error. Now:

- Records, access, roles, delegates, subnames with `resolver: "parent"`, primary names and migrations after a `Resolver.set` use the new resolver. They used to go to the old one. Two `Records.set` that both switch a name to the same resolver keep both writes' records.
- A write that has to read what an earlier one changes fails with `PlanStale` and says what to send first: copying or migrating records, `records: "handover"` of a resolver another name starts to use, a write on a subname whose parent gets another registry, a `Subname.update` that would undo an owner change, a transfer after a role grant, and a write to a resolver or registry not deployed yet.
- Creating the same ENSv1, Basenames or Linea subname twice fails with `NameNotAvailable`, instead of giving it to the second owner.
- `Name.transfer` after a `Name.setManager` makes the new owner the manager, and `Registry.setUri` keeps the renderer an earlier one sets.
- A wrapped ENSv1 subname created after its parent's renewal, without `expiry`, lasts as long as the renewed parent.

`Plan.merge` still merges plans prepared apart as they are. Pass writes that depend on each other in one array.
