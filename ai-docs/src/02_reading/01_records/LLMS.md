# Reading records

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

## Reading a profile

Read the records a profile page shows in one request. The selection decides
the shape of the result, so the type checker knows which fields exist.

```ts
import { ContentHash, type Ensforge, Records } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const records = await Records.get(ens, {
    name,
    // Text record keys. `Records.textKeys` lists the standard ones.
    texts: ["description", "url", "com.twitter"],
    // Coins by symbol, or by coin type. An EVM chain without an address of its
    // own falls back to the name's default EVM address (ENSIP-19).
    addresses: ["eth", "btc", "base"],
    contentHash: true
  })

  return {
    // `null` when the name has no resolver.
    resolver: records.resolver,
    description: records.texts.description,
    twitter: records.texts["com.twitter"],
    // EVM addresses are checksummed. Other coins use their own format, such as
    // a bech32 `bc1…` address for Bitcoin.
    eth: records.addresses.eth,
    btc: records.addresses.btc,
    base: records.addresses.base,
    // The content hash is decoded to a URI such as `ipfs://<cid>`. A gateway
    // turns it into a URL a browser loads.
    website: records.contentHash === null ? null : ContentHash.toGatewayUrl(records.contentHash.uri)
  }
}
```

## More examples

- **[Reading one record](./10_single-records.ts)**:
  Read a single address, text record or content hash when that is all the
  screen needs. Choose the coin by symbol, by chain ID or by coin type.
- **[Failing when a record is not set](./20_strict-reads.ts)**:
  Pass `strict: true` when a missing record is an error, such as before
  sending funds. The read rejects with a `ResolverError` whose `reason` says
  what is missing, and the result type drops `null`.
- **[Showing an avatar and a header](./30_avatar-and-header.ts)**:
  Read a name's avatar and header image as URLs an `<img>` tag loads. NFT
  avatars count only while the name's ETH address holds the token.
- **[Opening a name's website](./40_website.ts)**:
  Read the content hash (ENSIP-7) and turn it into a URL a browser loads,
  through a storage gateway of your choice.
- **[Reading an address for each chain](./50_multichain-addresses.ts)**:
  Read the address a name receives funds at on each EVM chain an app
  supports. A chain without an address of its own falls back to the name's
  default EVM address (ENSIP-19).
