---
"@ensforge/sdk": minor
---

`Records` replaces 1.2's `Record` module. `Records.get`, `Records.getAddress`, `Records.getText` and `Records.getContentHash` read records in both APIs, wherever the name lives.

- `Records.get` reads a selection of records in one Universal Resolver call, wildcards and CCIP-Read included. A name in an L2 namespace is read on its L2 when the client reaches that chain.
- `strict: true` fails with `ResolverError` (`ResolverNotFound`, `ResolverProfileUnsupported`, `RecordNotFound`) or `ConfigError` (`ChainNotConfigured`) instead of answering `null`. The strict overloads return the value without `null`.
- zlib-compressed ABI records decode with the platform's `DecompressionStream`: `fflate` is no longer a dependency.
- The address codecs of non-EVM coins and the content hash codecs load on demand. A read that selects neither, such as `Records.getText`, does not bundle them.
