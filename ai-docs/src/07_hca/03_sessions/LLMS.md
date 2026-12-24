# HCA sessions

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

## Approving a session key

The owner signs one approval, and a session key the app holds then sends the
HCA's executions within a fixed policy, without further prompts. Store the
session, check it before use, and check calls against its policy.

```ts
import { Ensforge, HcaError, HcaSession, Records, Write } from "@ensforge/sdk"
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"
import { getBlock } from "viem/actions"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // The session key stays with the app, such as in the browser's IndexedDB.
  // Only its address goes into the approval.
  const sessionKey = privateKeyToAccount(generatePrivateKey())

  // `validUntil` is compared with the block timestamp, so count from chain
  // time rather than the device's clock.
  const { timestamp } = await getBlock(Ensforge.viemClient(ens))

  // The client's wallet signs one EIP-712 approval. Nothing is sent: an
  // undeployed HCA is deployed by its first execution.
  const session = await HcaSession.authorize(ens, {
    sessionKey: sessionKey.address,
    // Unix seconds: one hour from now.
    validUntil: Number(timestamp) + 60 * 60
  })

  // The session holds no secret. Store it, or send it to the key's holder.
  const stored = HcaSession.toJson(session)
  const restored = HcaSession.fromJsonUnsafe(stored)

  // `problem` is `"expired"`, `"revoked"`, `"chain"` or `"signing-domain"`
  // when the session can no longer be used.
  const status = await HcaSession.getStatus(ens, { session: restored })

  // The policy allows record writes on the session's resolver, `.eth`
  // registrations to the owner, and the owner's primary name. Check a plan's
  // calls before routing it with the session, so a call outside the policy is
  // caught before anything is signed.
  const plan = await Write.prepare(ens, Records.set({ name, texts: { url: "https://example.com" } }))
  try {
    await HcaSession.checkCalls(ens, { session: restored, calls: plan.calls })
  } catch (error) {
    // `HcaActionNotAllowed` names the call the policy refuses. The owner's
    // wallet can still send the write, without the session.
    if (!HcaError.isHcaError(error) || error.reason._tag !== "HcaActionNotAllowed") throw error

    return { valid: status.valid, problem: status.problem, allowed: false, hca: session.hca }
  }

  return { valid: status.valid, problem: status.problem, allowed: true, hca: session.hca }
}
```
