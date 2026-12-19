---
"@ensforge/sdk": minor
---

Errors are rebuilt for 1.3.0 as eleven families, each a `Data.TaggedError` with a `reason`: `ConfigError`, `InputError`, `NameError`, `ResolverError`, `RegistrationError`, `AuthorizationError`, `ChainError`, `WalletError`, `GatewayError`, `PlanError` and `DnsError`.

- Narrow on `error.reason._tag`, or use `Effect.catchReason` in the Effect API. `error.code` keeps the SCREAMING code (`NAME_EXPIRED`).
- Every error has `hint`, `isRetryable`, `shortMessage`, `details`, `docsPath`, `docsUrl`, `metaMessages` and `version`, and its message lists them under the summary.
- The context field for the name is `ensName`, not `name`, which is the error class's name.
- `InternalError` (`UNEXPECTED`) is removed. A bug rejects with what was thrown; a viem or ox error that escapes rejects as a `ChainError`.
- `WALLET_NOT_CONFIGURED` moves to `WalletError`. `LOG_RANGE_TOO_LARGE` is no longer retryable.
- New codes: `INVALID_OPTION`, `INVALID_ARGUMENT`, `RESOLVER_OFFCHAIN` and `INSUFFICIENT_ALLOWANCE`.
- URLs in messages and error fields are redacted.
