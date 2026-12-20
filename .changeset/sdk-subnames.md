---
"@ensforge/sdk": minor
---

`Subname.create`, `Subname.update` and `Subname.remove` write subnames on ENSv1 and ENSv2 in both APIs. They replace 1.2's `subname.create`, `subname.update` and `subname.remove` and return `Write` values.

- `create` takes `owner`, `resolver` (an address, `"parent"` or `null`), `records`, `expiry`, `fuses`, `roles` and `emancipate`. Under an ENSv2 parent without a subregistry it deploys one, attaches it and registers the label.
- `create` with `upsert: true` updates an existing subname and keeps its owner unless `owner` is given.
- `remove` fails with `NameError` (`HasSubnames`) when the indexer lists children, unless `allowOrphanedSubnames` is set. Without an indexer it warns `SUBNAMES_UNCHECKED`.
- Refusals that 1.2 left to the revert fail before signing: burned fuses, a parent that cannot reach the child, a reduced expiry, missing roles and children that await migration (`NameRequiresMigration`).
- Plan steps have `atomic: true` when their calls must land together. `Write.send` refuses such a step with `WalletError` (`WalletBatchUnsupported`) when the wallet cannot batch atomically, before it sends anything.
- New warning codes: `WRAPPER_TOKEN_STRANDED` and `SUBNAMES_UNCHECKED`.
