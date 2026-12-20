---
"@ensforge/sdk": minor
---

The sdk no longer depends on `@ensdomains/content-hash`, `multiformats` or `cborg`. It encodes content hashes and CBOR ABI records itself, with the same bytes.

- `ContentHash.encode` and `ContentHash.decode` keep their API. They no longer log a warning for an IPNS record that holds a name instead of a key.
- `bzz://` URIs must be whole bytes of hex. content-hash read other characters as zero bytes.
- CBOR ABI records that hold byte strings, tags or integers beyond `Number.MAX_SAFE_INTEGER` keep their raw bytes, with `abi` set to `null`.
- Writing a CBOR ABI record fails with `InputError` (`InvalidRecordValue`) for a value JSON has no type for.
- Each non-EVM coin loads only its own address codec, on first use.
- `CoinType.encodeAddress` and `CoinType.decodeAddress` return a `Promise` in the Promise API and an `Effect` in the Effect API. `CoinType.encodeAddressUnsafe` and `CoinType.decodeAddressUnsafe` are removed.
