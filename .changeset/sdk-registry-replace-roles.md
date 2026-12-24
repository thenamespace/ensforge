---
"@ensforge/sdk": patch
---

`Registry.replace` with `registry` refuses to finish into a registry that still gives a role you have revoked since the first send. Before, the role came back. `Registry.replace` with the bigname indexer now copies subnames whose roles belong to other accounts, which it refused. It, and `Name.transfer` with `delegates: "revoke"`, no longer fail when an operator of the owner also holds a role itself.
