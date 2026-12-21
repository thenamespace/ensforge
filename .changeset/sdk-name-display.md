---
"@ensforge/sdk": minor
---

`Name` gains ENSIP-15 display helpers, an address spoofing check, and when a name stops resolving.

- `Name.beautify` and `Name.beautifyUnsafe` return a name's display form: normalized, with emoji presentation restored.
- `Name.split` reads each label: its normal form, its script group, and why ENSIP-15 rejects it.
- `Name.tokenize` returns ENSIP-15's tokens, to explain or clean up input.
- `Name.escape` writes invisible characters as `{HEX}`, so rejected input can be shown.
- `Name.looksLikeAddress` checks whether a label reads like an EVM, Bitcoin or Solana address.
- `Name.State.resolvesUntil` is the earliest expiry among a name and the ancestors it depends on. `Name.get` reads the ancestors below the TLD in the same batched rounds.

`@adraffy/ens-normalize` is now a direct dependency, at the version viem already installs.
