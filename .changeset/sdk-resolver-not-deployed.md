---
"@ensforge/sdk": patch
---

A resolver address without code now fails reads with `ResolverError` (`ResolverNotDeployed`, with the address) where the Universal Resolver reports it, instead of `ResolverNotFound`. Reads fail with it even without `strict`.
