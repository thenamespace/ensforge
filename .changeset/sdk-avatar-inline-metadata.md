---
"@ensforge/sdk": patch
---

`Records.getAvatar` reads NFT metadata that a token URI holds itself: `data:application/json` URLs, base64 or not, and bare JSON. A plain `data:` URL whose JSON held a `#`, such as an inline SVG's colour, read as `null` before.

With `strict`, NFT metadata that does not load (a network failure or a timeout) fails with `GatewayError` (`GatewayRequestFailed`), which is retryable. It failed with `GatewayResponseInvalid` before, which stays for metadata that is not JSON.
