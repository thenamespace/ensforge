---
"@ensforge/sdk": minor
---

HCA sessions and HCA funding move from `@ensforge/hca` into `@ensforge/sdk`, in the new `HcaSession` module.

- `HcaSession.authorize(ens, { sessionKey, validUntil })` replaces `hca.authorizeSession`. It signs under the session domain of the client's deployment: Rhinestone's `SmartSessionEmissary` domain on mainnet, and the `ENS HCA Authorization` domain of contracts-v2 v2.0.2 on Sepolia. 1.2 refused to sign on Sepolia.
- `HcaSession.Session` and `HcaSession.Terms` are Schema classes. `HcaSession.toJson` and `HcaSession.fromJson` store a session and read it back. `fromJson` returns a `Result` that fails with `InputError` `InvalidArgument` for text that is not a session; `fromJsonUnsafe` throws it.
- `HcaSession.getStatus(ens, { session })` replaces `hca.getSession`. It reports `"chain"`, `"expired"`, `"revoked"` or `"signing-domain"`.
- `HcaSession.checkCalls(ens, { session, calls })` replaces `hca.checkSessionCalls`. It fails with `HcaError` `HcaActionNotAllowed`, naming the call.
- `HcaSession.revokeAll()` replaces `hca.revokeSessions` and `hca.revokeSessionsSync`. It deploys an undeployed HCA first, so sessions approved for its address are revoked too.
- `authorize({ executor })` sizes the gas overhead cap from the executor's `quoteRefund`, and takes the refund token from it when `refund.token` is unset. A failed quote now fails `authorize`. In 1.2 it fell back to the 500k floor.
- `validUntil` and the refund caps that do not fit the validator's 48 or 96 bits fail with `InputError` `InvalidArgument`.
- `Hca.route` with a session fails with `HcaError` `HcaSessionInvalid` (`problem: "account"`) when the session belongs to another HCA.
- `Hca.route({ funding })` moves what the HCA lacks from the owner's wallet: a transfer for `HcaExecutor.owner()`, or an EIP-2612 permit and `transferFrom` at the start of the first execution for executors that send. `funding: "none"` fails with `WalletError` `InsufficientTokenBalance`.
- New plan warning `HCA_FUNDING`: tokens move from the owner's wallet to the HCA.
