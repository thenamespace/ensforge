---
"@ensforge/sdk": patch
---

Tell log range limits from rate limits. `Event.get`, `Event.watch` and `Name.watch` failed on RPC providers with a block range limit for about 3% of names, because the digits of the name's hash were read as an HTTP status. They now split the range. A rate limit sent as a JSON-RPC error now fails at once with `RateLimited`, which is retryable, instead of `LogRangeTooLarge` after many more requests.
