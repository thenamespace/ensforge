---
"@ensforge/sdk": patch
---

`Name.get` reads a wrapped subname past its expiry as `registered`, with its holder, while its parent still controls it. The NameWrapper keeps that holder and only lets the fuses lapse. An emancipated subname past its expiry stays `expired`, with no owner.
