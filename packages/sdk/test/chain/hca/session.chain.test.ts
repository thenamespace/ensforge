import { assert } from "@effect/vitest"
import { Abis, HcaSession as HcaSessionTypes } from "@ensforge/contracts"
import { Hca, HcaExecutor, HcaSession, Registration, Write } from "@ensforge/sdk/effect"
import { ChainClock } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, keccak256, zeroAddress, zeroHash } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { registrant } from "../registration/registration.test-utils.ts"
import { intentExecutor, sessionEnvelope, sessionVerdict } from "./rhinestone.test-utils.ts"

const magicValue = "0x1626ba7e"
const sessionKey = accounts.bob

DevnetTest.layer(Mainnet)("HcaSession on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "authorizes a session the validator accepts, within its policy, until it expires or is revoked",
      () =>
        Effect.gen(function*() {
          const { l1, layer, signer } = yield* registrant()
          const registrar = l1.ensV2.ethRegistrar.address
          const commit = {
            to: registrar,
            data: encodeFunctionData({ abi: Abis.v2.ethRegistrar, functionName: "commit", args: [keccak256("0x01")] })
          }
          yield* Write.send(Hca.deploy()).pipe(Effect.provide(layer))
          const now = yield* ChainClock.now(Mainnet)

          const session = yield* HcaSession.authorize({
            sessionKey: sessionKey.address,
            validUntil: Number(now) + 3600
          })
            .pipe(Effect.provide(layer))
          const envelope = yield* sessionEnvelope(l1, session, { sessionKey, calls: [commit] })

          // Mainnet runs the contracts-v2 v1.0.1 validator, which checks the smart-session domain (D3, L42).
          assert.strictEqual(session.signingDomain, "smart-session")
          assert.strictEqual(session.owner, signer.address)
          assert.strictEqual(yield* sessionVerdict(l1, session, envelope), magicValue)
          assert.deepStrictEqual(
            yield* HcaSession.getStatus({ session }).pipe(Effect.provide(layer)),
            { valid: true, problem: null }
          )

          // Another signer's approval of the same session.
          const forged = yield* l1.use(() =>
            accounts.carol.signTypedData(HcaSessionTypes.typedData({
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
          const forgedEnvelope = yield* sessionEnvelope(l1, session, {
            sessionKey,
            calls: [commit],
            ownerSignature: forged
          })
          assert.strictEqual(yield* sessionVerdict(l1, session, forgedEnvelope), "InvalidSigner")

          // A registration with a subregistry is outside the policy, and `checkCalls` says so before signing.
          const register = {
            to: registrar,
            data: encodeFunctionData({
              abi: Abis.v2.ethRegistrar,
              functionName: "register",
              args: [
                "session-name",
                signer.address,
                zeroHash,
                accounts.carol.address,
                session.terms.resolver,
                31_536_000n,
                zeroAddress,
                zeroHash
              ]
            }),
            value: 0n
          }
          const registerEnvelope = yield* sessionEnvelope(l1, session, { sessionKey, calls: [register] })
          const refused = yield* Effect.flip(HcaSession.checkCalls({ session, calls: [register] }))
            .pipe(Effect.provide(layer))
          assert.strictEqual(yield* sessionVerdict(l1, session, registerEnvelope), "PolicyRuleFailed")
          assert.strictEqual(refused.reason._tag, "HcaActionNotAllowed")

          // A gas refund above the session's exchange-rate ceiling.
          const refundEnvelope = yield* sessionEnvelope(l1, session, {
            sessionKey,
            calls: [commit],
            refund: {
              token: session.terms.refundToken,
              exchangeRate: session.terms.maxRefundExchangeRate + 1n,
              amount: 1n
            }
          })
          assert.strictEqual(yield* sessionVerdict(l1, session, refundEnvelope), "GasRefundNotAllowed")

          yield* ChainClock.warp(Mainnet, BigInt(session.terms.validUntil) + 1n)
          const expired = yield* sessionEnvelope(l1, session, { sessionKey, calls: [commit] })
          assert.strictEqual(yield* sessionVerdict(l1, session, expired), "InvalidSessionData")
          assert.deepStrictEqual(
            yield* HcaSession.getStatus({ session }).pipe(Effect.provide(layer)),
            { valid: false, problem: "expired" }
          )
        }),
      { meta: { cases: ["Z02", "Z03"] } }
    )

    it.effect(
      "revokes every session, deploying an undeployed HCA first (M35)",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* registrant()
          const now = yield* ChainClock.now(Mainnet)
          const session = yield* HcaSession.authorize({
            sessionKey: sessionKey.address,
            validUntil: Number(now) + 3600
          })
            .pipe(Effect.provide(layer))
          const commit = {
            to: l1.ensV2.ethRegistrar.address,
            data: encodeFunctionData({ abi: Abis.v2.ethRegistrar, functionName: "commit", args: [zeroHash] })
          }

          const result = yield* Write.send(HcaSession.revokeAll()).pipe(Effect.provide(layer))
          const account = yield* Hca.get().pipe(Effect.provide(layer))
          const envelope = yield* sessionEnvelope(l1, session, { sessionKey, calls: [commit] })

          assert.strictEqual(session.terms.sessionNonce, 0n)
          assert.deepStrictEqual(result.plan.steps.map((step) => step.id), ["hca-deploy", "revoke"])
          assert.isTrue(account.deployed)
          assert.strictEqual(account.sessionNonce, 1n)
          assert.strictEqual(yield* sessionVerdict(l1, session, envelope), "InvalidSessionData")
          assert.deepStrictEqual(
            yield* HcaSession.getStatus({ session }).pipe(Effect.provide(layer)),
            { valid: false, problem: "revoked" }
          )

          const again = yield* Write.send(HcaSession.revokeAll()).pipe(Effect.provide(layer))
          assert.deepStrictEqual(again.plan.steps.map((step) => step.id), ["revoke"])
        }),
      { meta: { cases: ["Z05"] } }
    )

    it.effect("refuses to route with a session of another HCA before signing anything (H2)", () =>
      Effect.gen(function*() {
        const { l1, layer: carol } = yield* registrant(accounts.carol)
        const { layer } = yield* registrant()
        const now = yield* ChainClock.now(Mainnet)
        const session = yield* HcaSession.authorize({ sessionKey: sessionKey.address, validUntil: Number(now) + 3600 })
          .pipe(Effect.provide(carol))
        const via = Hca.route({ executors: [intentExecutor(l1, { sessionKey })], session })

        const error = yield* Effect.flip(
          Write.prepare(Registration.register({ names: "other-session.eth", duration: Registration.years(1) }), { via })
        ).pipe(Effect.provide(layer))

        assert.strictEqual(error._tag, "HcaError")
        assert.deepInclude(error.reason, { _tag: "HcaSessionInvalid", problem: "account" })
      }))

    it.effect("sizes the gas overhead cap from the executor's quoted refund, in its token (M34)", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* registrant()
        const token = l1.ensV2.paymentTokens.dai
        const quoting = HcaExecutor.make({
          id: "quoting",
          capabilities: { sessions: true, sponsorship: false, deploys: true },
          quoteRefund: () => Effect.succeed({ token, exchangeRate: 1n, gasOverhead: 3_000_000n, amount: 1n })
        })
        const now = yield* ChainClock.now(Mainnet)

        const session = yield* HcaSession.authorize({
          sessionKey: sessionKey.address,
          validUntil: Number(now) + 3600,
          executor: quoting
        }).pipe(Effect.provide(layer))

        assert.strictEqual(session.terms.maxRefundGasOverhead, 12_000_000n)
        assert.strictEqual(session.terms.refundToken, token)
      }))

    it.effect("refuses a validUntil the validator cannot store", () =>
      Effect.gen(function*() {
        const { layer } = yield* registrant()

        const error = yield* Effect.flip(
          HcaSession.authorize({ sessionKey: sessionKey.address, validUntil: 2 ** 48 }).pipe(Effect.provide(layer))
        )

        assert.strictEqual(error._tag, "InputError")
        assert.deepInclude(error.reason, { _tag: "InvalidArgument", argument: "validUntil" })
      }))
  })
})
