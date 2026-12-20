---
"@ensforge/react": minor
---

Add a `Read` definition for every public sdk read, and the named read hooks.

- Each sdk module has a module of reads, such as `RecordsReads.getText`, `NameReads.get` and `IndexerReads.getSubnames`. Each is keyed by the sdk function's span name, such as `"Records.getText"`. They replace 1.2's `Actions` paths in `useRead`, `useSuspenseRead` and `useInfiniteRead`.
- `useName`, `useText`, `useAddress`, `useAvatar`, `useRecords`, `usePrimaryName`, `useAvailability`, `useRegistrationPrice`, `usePermissions` and `useMigrationStatus` read as in 1.2. `useNamesForAddress`, `useSubnames` and `useNameHistory` list pages as in 1.2.
- A hook's `error` is now its read's typed error, the value the sdk's Promise API rejects with.
- `useAddress` narrows its value to the coin: an `Address` for ETH and other EVM coins, a `string` otherwise. `useRecords` still narrows to the selection.
