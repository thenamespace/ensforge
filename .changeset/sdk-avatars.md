---
"@ensforge/sdk": minor
---

`Records.getAvatar` reads a name's avatar as a URL in both APIs.

- `ipfs://`, `ipns://` and `ar://` avatars become gateway URLs. `gateways` overrides the client's for one call.
- An `eip155:` NFT avatar resolves to its token's image only while the name's address owns the token. The token is read on its own chain when the client reaches it, and the avatar is `null` when it does not.
- `data:` URLs come back as they are. Other schemes count as no avatar.
- `strict: true` fails with `ResolverError` (`RecordNotFound`) when the name has no avatar, and with `ResolverError` (`RecordInvalid`) when it resolves to no image, such as an NFT the name's address does not hold.
