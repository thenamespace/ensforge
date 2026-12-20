---
"@ensforge/sdk": minor
---

Add `Records.set`, the record write. It writes texts, addresses, the content hash, ABIs, the public key, the name record, interfaces and data records in one transaction, and `null` deletes one. `clear: true` deletes every record first, and `resolver` writes to another resolver and points the name at it.

It refuses before signing when the signer may not write the records or the resolver cannot take them. Names in an L2 namespace are written on their L2. ERC-7884 resolvers get a signed off-chain write to their gateway.

1.2's `record.set` and `record.setSync` become `Records.set` sent with `Write.send`, which waits for the receipt.
