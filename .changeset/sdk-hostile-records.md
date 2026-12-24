---
"@ensforge/sdk": patch
---

Odd records and input no longer crash or stall a read:

- `Records.getAvatar` and `Records.getHeader` treat an NFT token ID over 256 bits as no image.
- A content hash with an oversized IPNS key is refused instead of blocking the thread.
- `Resolver.getLink` answers `null` when the name's resolver has no code.
- Unknown coin names such as `"constructor"`, coin types over 256 bits, interface IDs that are not 4 bytes and ABIs that are not JSON fail with `InputError`.
- A text record of a DNS name reads as `null` when its resolver answers with an unknown error.
