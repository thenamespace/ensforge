---
"@ensforge/sdk": minor
---

The Rhinestone executor moves from `@ensforge/hca` into `@ensforge/sdk`.

- `HcaExecutor.rhinestone({ sdk, sessionSigner?, ownerAccount?, sponsored?, feeToken?, maxRefund? })` replaces `rhinestone()`. ensforge does not depend on `@rhinestone/sdk`. You pass a client of `@rhinestone/sdk` 1.22.0 with the ENS app patch.
- A stock `@rhinestone/sdk` derives another address for the HCA. The executor checks this before it prepares an intent, and fails with `HcaError` `HcaSdkUnsupported`.
- The HCA's owner is `ownerAccount`, or else the wallet's account. A JSON-RPC wallet account signs through the wallet.
- `sponsored` is false unless you set it. Unsponsored intents pay in `feeToken`, else in the session's refund token, else in the network's USDC.
- A session intent carries the session's nonce and terms in its `enableData`. A session that pays in a token other than its refund token fails with `HcaError` `HcaActionNotAllowed`.
- Before it signs, the executor checks the route against the write. A route that runs other calls, signs other messages, or refunds more than the session's caps or `maxRefund` fails with `HcaError` `HcaRouteRejected`. A refund over the session's caps failed with `HcaSessionInvalid` in 1.2.
- The executor quotes fees and the session's gas overhead (`quoteRefund`), and reports an intent's status.
