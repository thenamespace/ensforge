---
"@ensforge/sdk": patch
---

Read a Linea subname as registered after its wrapper expiry passes while its parent still controls it. The NameWrapper keeps its holder, but ensforge read it as expired and available, and refused every write to it.
