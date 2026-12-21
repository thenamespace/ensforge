import { assert, layer } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Hca, HcaExecutor, HcaSession, Name, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, parseAbi } from "viem"
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"

import { accountOf } from "./accounts.test-utils.ts"
import { liveClient, paymentTokens } from "./live.test-utils.ts"

const owner = accountOf("hcaSession")
const pimlicoKey = process.env["ENSFORGE_PIMLICO_API_KEY"] ?? ""
// A key made for this run only: the app keeps it, the owner approves its address.
const sessionKey = privateKeyToAccount(generatePrivateKey())

const textCall = (session: HcaSession.Session) => ({
  to: session.terms.resolver,
  data: encodeFunctionData({
    abi: Abis.v2.permissionedResolver,
    functionName: "setText",
    args: [Name.namehashUnsafe("session.eth"), "url", "https://session.live.example"]
  }),
  value: 0n
})

// The session outlives every test of the file and is revoked by the last ones.
let session: HcaSession.Session

layer(liveClient("hcaSession"), { excludeTestServices: true })("HcaSession on Sepolia", (it) => {
  it.effect("authorizes a session key for the HCA under the hca signing domain, valid on chain", () =>
    Effect.gen(function*() {
      const hca = yield* Hca.predictAddress()
      const { sessionNonce } = yield* Hca.get()

      session = yield* HcaSession.authorize({
        sessionKey: sessionKey.address,
        validUntil: Math.floor(Date.now() / 1000) + 3600
      })
      const status = yield* HcaSession.getStatus({ session })

      assert.deepInclude(session, {
        chainId: 11155111,
        hca,
        owner: owner.address,
        sessionKey: sessionKey.address,
        signingDomain: "hca"
      })
      assert.strictEqual(session.terms.sessionNonce, sessionNonce)
      assert.deepStrictEqual(status, { valid: true, problem: null })
    }))

  it.effect("round-trips the session through JSON", () =>
    Effect.gen(function*() {
      const read = yield* Effect.fromResult(HcaSession.fromJson(HcaSession.toJson(session)))

      assert.instanceOf(read, HcaSession.Session)
      assert.deepStrictEqual(read, session)
    }))

  it.effect("allows record writes on the session's resolver, and refuses calls outside its policy", () =>
    Effect.gen(function*() {
      const mint = {
        to: paymentTokens.usdc,
        data: encodeFunctionData({
          abi: parseAbi(["function mint(address to, uint256 amount)"]),
          functionName: "mint",
          args: [session.hca, 1n]
        }),
        value: 0n
      }

      yield* HcaSession.checkCalls({ session, calls: [textCall(session)] })
      const refused = yield* Effect.flip(HcaSession.checkCalls({ session, calls: [textCall(session), mint] }))

      assert.strictEqual(refused._tag, "HcaError")
      assert.strictEqual(refused.reason._tag, "HcaActionNotAllowed")
    }))

  it.effect.skipIf(pimlicoKey === "")(
    "refuses a session write through Pimlico, which cannot send session executions",
    () =>
      Effect.gen(function*() {
        const via = Hca.route({ executors: [HcaExecutor.pimlico({ apiKey: pimlicoKey })], session })

        const refused = yield* Effect.flip(Write.prepare(Hca.execute({ calls: [textCall(session)] }), { via }))

        assert.strictEqual(refused._tag, "HcaError")
        assert.deepInclude(refused.reason, { _tag: "HcaExecutorUnsupported", executors: ["pimlico"] })
      })
  )

  it.effect("revokes every session by moving the HCA's session nonce", () =>
    Effect.gen(function*() {
      yield* Write.send(HcaSession.revokeAll())
      const account = yield* Hca.get()
      const status = yield* HcaSession.getStatus({ session })

      assert.isTrue(account.deployed)
      assert.strictEqual(account.sessionNonce, session.terms.sessionNonce + 1n)
      assert.deepStrictEqual(status, { valid: false, problem: "revoked" })
    }))
})
