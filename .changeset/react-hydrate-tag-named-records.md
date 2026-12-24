---
"@ensforge/react": patch
---

Fix hydration of prefetched values that have a field named `~bigint` or `~bytes`, such as a text record a name's owner called that. It failed the page or changed the value.
