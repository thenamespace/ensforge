---
"@ensforge/sdk": minor
---

`Records` gains typed record schemas, form validation and a text key catalog. `CoinType` lists its coins.

- `Records.schema` declares an app's own records with Effect `Schema` codecs. `Records.getTyped` reads and decodes them,
  and `Records.setTyped` encodes them into a `Records.set` write. `Records.decodeTyped` and `Records.encodeTyped` work
  on records already held.
- A stored record its codec does not decode fails with `ResolverError` and the new reason `RecordInvalid`.
- `Records.validate` checks record values as `Records.set` does before it reads the chain, so a form refuses the same
  values with the same `InputError`.
- `Records.textKeys` lists the standard text record keys (ENSIP-5, ENSIP-18 and common service keys), and
  `Records.Selection` and `Records.Changes` autocomplete them.
- `CoinType.list` returns every coin with its symbol, name, coin type and EVM chain, for address pickers.
- `Records.set` and the other record writes now refuse a malformed public key on every resolver, not only on ENSv1
  resolvers.
