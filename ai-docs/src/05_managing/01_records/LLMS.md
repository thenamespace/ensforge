# Writing records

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

## Checking a form before writing

Run the checks `Records.set` runs on record values while the user types, so
the form refuses what the write would. Nothing is read from the chain.

```ts
import { type Ensforge, InputError, Records } from "@ensforge/sdk"

export const program = async (_ens: Ensforge.Ensforge, name: string) => {
  // What the user typed. The ETH address is too short.
  const form = { url: "https://example.com", eth: "0x1234", btc: "" }

  try {
    const changes = await Records.validate({
      texts: { url: form.url },
      // An empty field deletes the record: `null` deletes, and a record left
      // out stays as it is.
      addresses: { eth: form.eth, btc: form.btc === "" ? null : form.btc }
    })

    // The values passed: build the write from them.
    return { valid: true, write: Records.set({ name, ...changes }).operation }
  } catch (error) {
    // `InvalidAddress`, `InvalidCoinType`, `InvalidContentHash` or
    // `InvalidRecordValue`, with a message to show next to the field.
    if (InputError.isInputError(error)) return { valid: false, reason: error.reason._tag, message: error.message }
    throw error
  }
}
```

## More examples

- **[Declaring an app's own records](./10_typed-records.ts)**:
  Declare the records an app reads and writes once, with Effect `Schema`
  codecs, and read them with their types. A JSON text record decodes to an
  object, and a malformed one fails instead of reaching the app.
- **[Replacing every record](./20_replace-records.ts)**:
  Delete every record of a name and write a new set in the same transaction,
  so the name never resolves to a half-cleared profile.
- **[Updating a profile](./30_set-records.ts)**:
  Write several records of a name in one transaction: texts, addresses and the
  content hash. ensforge finds the name's resolver and checks that the signer
  may write to it before the wallet prompt.
- **[Saving an app's own records](./40_set-typed-records.ts)**:
  Write records a `Records.schema` declares from their types. The schema
  encodes them, so the app never builds the stored strings itself.
