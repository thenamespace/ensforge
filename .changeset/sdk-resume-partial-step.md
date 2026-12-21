---
"@ensforge/sdk": patch
---

`Write.resume` sends the calls of a step that were not sent before it stopped. A step of several calls sent one transaction at a time used to resume as if it had finished once its first call landed.
