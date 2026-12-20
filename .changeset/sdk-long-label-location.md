---
"@ensforge/sdk": patch
---

`Name.getLocation` and `Name.get` name the right parent for an off-chain name with a label over 255 bytes. The Universal Resolver's encoding writes such a label as its 66-byte labelhash, and the parent was the whole name before.
