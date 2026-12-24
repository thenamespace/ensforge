---
title: "Writing records"
description: "Records.set for texts, addresses and content hashes, checking a form, typed records with a schema, and clearing."
---

`Records.set` writes records of a name in one transaction, one `multicall` on its resolver. ENSv1 resolvers and the
ENSv2 PermissionedResolver both work; ensforge reads the kind on chain.

- `texts` by key, `addresses` by coin symbol (`"eth"`, `"btc"`) or decimal coin type, `contentHash` as a URI such as
  `ipfs://<cid>`, and `abi`, `pubkey`, `nameRecord`, `interfaces` and `data`. `null` deletes a record; a record left
  out keeps its value.
- `clear: true` deletes every record before the new ones are written. `resolver` writes the records to another
  resolver and points the name at it in the same step.
- A name without records of its own on a PermissionedResolver reads the resolver's default records. Its first write hides
  them, with the warning `RECORDS_NOT_COPIED`: write the ones to keep in the same call.
- It refuses before signing with `AuthorizationError` (`NotOwner`, `MissingRoles`, `FuseBurned`) when the signer may
  not write the records, `ResolverError` (`ResolverNotFound`, `ResolverProfileUnsupported`) when the resolver cannot
  take them, and `InputError` (`InvalidAddress`, `InvalidContentHash`, `InvalidRecordValue`) for bad values.
- `Records.validate` runs the value checks alone, without the chain, so a form refuses what the write would.
- `Records.schema` declares an app's own records with Effect `Schema` codecs. `Records.getTyped` reads and decodes
  them; `Records.setTyped` encodes and writes them as `Records.set` does.
- A resolver that keeps its records off-chain takes no writes: `ResolverError` (`ResolverOffchain`). An ERC-7884
  resolver that takes writes through its gateway gets an off-chain step the signer signs. One that takes writes on
  another chain needs `Resolver.set` sent first: `resolver` fails with `InputError` (`InvalidArgument`).
