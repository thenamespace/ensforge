---
title: "Reading records"
description: "Addresses, text records and content hashes in one request, single records, and strict reads."
---

The `Records` module reads a name's records: addresses (ENSIP-9, ENSIP-11), text records (ENSIP-5, ENSIP-18), the
content hash (ENSIP-7), the ABI, the public key, interfaces and data records.

- `Records.get` reads a selection of records in one Universal Resolver call (ENSIP-10). Use it to show a profile.
- `Records.getAddress`, `Records.getText`, `Records.getContentHash`, `Records.getAvatar` and `Records.getHeader` read
  one record each.
- A record that is not set reads as `null`. A name without a resolver reads as all `null` too.
- With `strict: true`, a read fails with a `ResolverError` instead: `ResolverNotFound` when the name has no resolver,
  `RecordNotFound` when the record is not set.
- A gateway that fails is not a missing record. A read of one record fails with its `GatewayError`. `Records.get` answers
  `null` for the records a gateway failed on when it answered others, and fails with `strict: true`.
- An EVM chain without an address of its own answers with the name's default EVM address (ENSIP-19).
- Invalid input fails with an `InputError`, such as `InvalidName` or `InvalidCoinType`, with or without `strict`.

Every read follows wildcards and CCIP-Read. A name in an L2 namespace is read on its L2 when the client has a
transport for that chain. `Records.textKeys` lists the standard text record keys; any other key works too.
