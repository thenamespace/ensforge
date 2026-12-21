## Handling errors

Promise functions reject with an ensforge error, and Effect functions fail with the same instance. There is one
error class per family, and each has a tagged `reason` for the specific failure:

| Family               | What failed                                                                   |
| -------------------- | ----------------------------------------------------------------------------- |
| `ChainError`         | The RPC transport, a reverted call or transaction, receipts                   |
| `ConfigError`        | The client's setup: chain, deployment, transports, options, indexer           |
| `InputError`         | A value passed to the call: name, address, coin type, duration                |
| `NameError`          | The name's state: not registered, expired, wrapped, locked, not migrated      |
| `ResolverError`      | No resolver, a missing record, an unsupported profile, records kept elsewhere |
| `GatewayError`       | A CCIP-Read (EIP-3668) gateway request or answer                              |
| `AuthorizationError` | The signer may not make the change: not the owner, missing roles, a fuse      |
| `WalletError`        | The wallet: none configured, the user rejected, wrong chain, low balance      |
| `PlanError`          | A write plan: stale, for another chain or account, not found                  |
| `RegistrationError`  | Commit-reveal steps, the duration, the payment token                          |
| `IndexerError`       | An indexer read: unsupported, unavailable, rate limited, behind               |
| `DnsError`           | Importing or proving a DNS name (DNSSEC)                                      |
| `MigrationError`     | Migrating a name from ENSv1 to ENSv2                                          |
| `HcaError`           | Hidden contract accounts, their executors and sessions                        |

- Narrow on the family's `_tag` (`"ResolverError"`), then on `reason._tag` (`"RecordNotFound"`). Each family has a
  guard that works across duplicate copies of the package, such as `ResolverError.isResolverError`.
  `EnsforgeError.isEnsforgeError` recognises every family.
- Every error has `code` (a stable string such as `"RECORD_NOT_FOUND"`), `shortMessage`, `hint` (what to do),
  `isRetryable`, `details` (the cause's message, URLs redacted), `docsUrl` and `version`. `message` holds all of
  them in viem's layout. Context fields say where it happened when known: `operation`, `ensName`, `chainId`,
  `account`, `contract`, `functionName`, `planId` and `step`.
- Tags and codes change only in a major release.
- `isRetryable` is true for `RpcRequestFailed`, `RpcTimeout`, `RateLimited`, `TransactionReplaced`, `NonceConflict`,
  `GatewayRequestFailed`, `IndexerUnavailable`, `IndexerRateLimited`, `IndexerBehind`, `CommitmentTooNew` and
  `HcaBundlerRejected`. Everything else fails the same way again.
- Record and primary-name reads answer `null` for missing data. Pass `strict: true` to get a `ResolverError` instead.
- A cancelled Promise call rejects with `signal.reason`, not an ensforge error.
- In the Effect API, catch with `Effect.catchTag("ResolverError", …)`, `Effect.catchReason("ResolverError",
  "RecordNotFound", …)` or `Effect.catchReasons("ResolverError", { … })`.
