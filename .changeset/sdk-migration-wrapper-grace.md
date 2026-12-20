---
"@ensforge/sdk": patch
---

`Migration.get` and `Migration.migrate` block a wrapped `.eth` name with `wrapper-out-of-sync` as soon as the NameWrapper stops transferring it: from its stale NameWrapper expiry less the 90-day grace period. Before, the blocker appeared only once that expiry had passed, and a migration planned in between reverted.
