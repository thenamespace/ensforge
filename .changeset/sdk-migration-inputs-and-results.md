---
"@ensforge/sdk": patch
---

Fix several cases of `Migration.migrate`. A migration no longer fails with `VerificationFailed` after it landed when the given `records` had an empty text, empty data or a CIDv0 content hash. `resume: true` normalizes the listed subnames, so it no longer skips one typed another way. `preserveManager` keeps the manager of a name in its grace period. The result names the registry of a locked child that migrates with its parent, not the zero address. An empty `names`, a malformed or zero `owner`, a malformed `resolver` and a `resolver` without code are refused before anything is sent.
