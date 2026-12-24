---
title: "HCA sessions"
description: "Approving a session key for prompt-free writes, storing and checking sessions, and revoking them."
---

A session lets a key the app holds send the HCA's executions within a fixed policy, without owner prompts.

- `HcaSession.authorize(ens, { sessionKey, validUntil })` has the owner sign one EIP-712 approval. It sends nothing.
  `validUntil` is in whole Unix seconds.
- The policy allows `.eth` registrations to the owner, record writes on the session's one resolver, the owner's
  primary name, payment approvals to the registrar, and one refund-token pull. `HcaSession.checkCalls` checks calls
  against it before anything is signed.
- `HcaSession.toJson` and `HcaSession.fromJsonUnsafe` store a session. It holds no secret.
- `HcaSession.getStatus` says whether a session is still valid, and why not: `expired`, `revoked`, `chain` or
  `signing-domain`.
- Send with the session through `Hca.route({ executors: [HcaExecutor.rhinestone({ sdk, sessionSigner })], session })`.
  The Pimlico and generic bundler executors cannot send session executions.
- `HcaSession.revokeAll()` revokes every session of the signer's HCA by incrementing its session nonce.
