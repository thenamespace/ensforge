---
"@ensforge/sdk": minor
---

`CoinType` and `ContentHash` hold the record codecs, the same values in both APIs. Helpers that can fail return a `Result`, and their `…Unsafe` twins throw the same `InputError`.

- `CoinType.from` is renamed `CoinType.fromInputUnsafe`; `CoinType.fromInput` returns a `Result`.
- `CoinType.fromChainId`, `ContentHash.encode` and `ContentHash.decode` return a `Result`. Their `…Unsafe` twins replace the 1.2 functions, which threw.
- `CoinType.encodeAddress` and `CoinType.decodeAddress` return a `Promise` (an `Effect` in the Effect API), since a non-EVM coin loads its codec on first use.
- `CoinType.encodeAddress` fails with `InvalidCoinType`, not `InvalidAddress`, for a coin without a codec.
