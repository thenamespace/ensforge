---
"@ensforge/sdk": patch
---

`Records.get` reads several records of an off-chain name with one gateway request. The Universal Resolver splits a batch into one request per record, so the batch goes whole to the name's ENSIP-10 resolver, as ensjs does. A gateway that rejects the batch falls back to the Universal Resolver. Names on chain cost the same single call as before. Reads with `gatewayUrls` keep the Universal Resolver.

Without `strict`, a record read of a name whose gateway answers HTTP 404 reads as no records, as for a name without a resolver. With `strict` it still fails with `GatewayError` (`GatewayRequestFailed`).
