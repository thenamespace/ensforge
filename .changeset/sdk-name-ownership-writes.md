---
"@ensforge/sdk": minor
---

`Name.transfer`, `Name.setManager`, `Name.reclaim` and `Name.setTtl` are write constructors. Send them with `Write.send`. They replace 1.2's `name.transfer`, `name.setManager`, `name.reclaim` and `name.setTtl`, and their `…Sync` twins.

- `Name.transfer` takes `to` as an address or a name, and trims whitespace. The zero address, the current holder and a name without an ETH address fail with `InputError` before anything is signed.
- On ENSv2, `unsafe: "auto"` sends `unsafeTransfer` with the `TRANSFER_UNSAFE` warning when the registry refuses a safe transfer. `unsafe: false` fails with `NameError` (`RegistryNotEmancipated`) or `AuthorizationError` (`TransferDisallowed`).
- A holder without `canTransferAdmin` fails with `AuthorizationError` (`TransferDisallowed`) before signing.
- `delegates: "keep"` warns `ROLES_RETAINED`. `delegates: "revoke"` needs an indexer and fails with `ConfigError` (`IndexerNotConfigured`) without one.
- `records: "handover"` fails with `InputError` (`InvalidArgument`) for a resolver that may serve other names. Without an indexer it warns `RESOLVER_SHARING_UNCHECKED`. `records: "keep"` warns `RECORD_CONTROL_RETAINED` when the sender keeps resolver roles.
- `setEthAddress` that the sender cannot write warns `ETH_ADDRESS_NOT_SET` instead of failing.
- `role: "registrant"` on a wrapped, ENSv2 or non-`.eth` name fails with `NameError` (`UnsupportedProtocol`).
- Ownership writes accept an ENSv1 name that ENSv2 resolution no longer reaches.
- `Name.setManager`, `Name.reclaim` and `Name.setTtl` fail on ENSv2 names with `NameError` (`UnsupportedProtocol`). `Name.setTtl` rejects a TTL outside 0 to 2^64 - 1 with `InputError` (`InvalidArgument`).
