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
- Invalid input fails with an `InputError`, such as `InvalidName` or `InvalidCoinType`, with or without `strict`.

Every read follows wildcards and CCIP-Read. A name in an L2 namespace is read on its L2 when the client has a
transport for that chain. `Records.textKeys` lists the standard text record keys; any other key works too.
