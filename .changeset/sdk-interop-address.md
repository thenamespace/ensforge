---
"@ensforge/sdk": minor
---

Add `InteropAddress`: `encode` and `decode` ERC-7930 interoperable addresses, with `encodeUnsafe` and `decodeUnsafe`. EVM chains decode to a chain id and a checksummed address; other chain types keep their raw bytes. Invalid input fails with the new `InputError` reason `InvalidInteropAddress`.
