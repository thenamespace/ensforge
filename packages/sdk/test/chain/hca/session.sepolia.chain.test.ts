import { assert } from "@effect/vitest"
import { Abis, HcaSession as HcaSessionTypes } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Hca, HcaSession, Write } from "@ensforge/sdk/effect"
import { ChainClock, Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, http, zeroHash } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { Sepolia } from "../../devnet/index.ts"
import { sessionEnvelope, sessionVerdict } from "./rhinestone.test-utils.ts"

const sessionKey = accounts.bob

// Sepolia runs the contracts-v2 v2.0.2 validator, which checks sessions under its own `ENS HCA Authorization` domain
// (#498). 1.2 refused to sign under it.
DevnetTest.layer(Sepolia)("HcaSession on the Sepolia devnet", (it) => {
  it.layer(DevnetTest.isolated(Sepolia), { buildPerTest: true })((it) => {
    it.effect("signs sessions under the hca domain, which the v2.0.2 validator accepts, and no other (D3, L42)", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Sepolia, "l1")
        const signer = yield* DevnetTest.TestAccount
        const layer = Ensforge.layer({
          chain: l1.chain,
          transports: { [l1.chainId]: http(l1.rpcUrl) },
          deployment: toDeployment(l1),
          account: signer,
          storage: Plan.memoryStorage(),
          publicRpc: false
        })
        const commit = {
          to: l1.ensV2.ethRegistrar.address,
          data: encodeFunctionData({ abi: Abis.v2.ethRegistrar, functionName: "commit", args: [zeroHash] })
        }
        yield* Write.send(Hca.deploy()).pipe(Effect.provide(layer))
        const now = yield* ChainClock.now(Sepolia)

        const session = yield* HcaSession.authorize({ sessionKey: sessionKey.address, validUntil: Number(now) + 3600 })
          .pipe(Effect.provide(layer))
        const accepted = yield* sessionEnvelope(l1, session, { sessionKey, calls: [commit] })
        // The same approval signed under the smart-session domain, which mainnet's validator checks.
        const otherDomain = yield* l1.use(() =>
          signer.signTypedData(HcaSessionTypes.typedData({
            domain: "smart-session",
            sessions: [{
              chainId: session.chainId,
              session: HcaSessionTypes.signedSession({
                account: session.hca,
                sessionKey: session.sessionKey,
                salt: HcaSessionTypes.salt({ ...session.terms, validUntil: BigInt(session.terms.validUntil) })
              })
            }]
          }))
        )
        const refused = yield* sessionEnvelope(l1, session, {
          sessionKey,
          calls: [commit],
          ownerSignature: otherDomain
        })
        const relabelled = new HcaSession.Session({ ...session, signingDomain: "smart-session" })

        assert.strictEqual(session.signingDomain, "hca")
        assert.strictEqual(yield* sessionVerdict(l1, session, accepted), "0x1626ba7e")
        assert.strictEqual(yield* sessionVerdict(l1, session, refused), "InvalidSigner")
        assert.deepStrictEqual(
          yield* HcaSession.getStatus({ session: relabelled }).pipe(Effect.provide(layer)),
          { valid: false, problem: "signing-domain" }
        )
      }))
  })
})
