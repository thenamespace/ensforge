import { assert, describe, it } from "@effect/vitest"
import { HcaSession as HcaSessionTypes } from "@ensforge/contracts"
import { HcaSession } from "@ensforge/sdk"
import { Ensforge, HcaSession as HcaSessionEffect } from "@ensforge/sdk/effect"
import type { HcaContracts } from "@ensforge/sdk/internal/hca/deployment"
import { approval } from "@ensforge/sdk/internal/hca/session/domain"
import * as Effect from "effect/Effect"
import { zeroAddress, zeroHash } from "viem"
import { mainnet } from "viem/chains"

const session = new HcaSession.Session({
  chainId: 11155111,
  hca: "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8",
  owner: "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539",
  sessionKey: "0x0000000000000000000000000000000000000001",
  terms: new HcaSession.Terms({
    validUntil: 1_800_000_000,
    sessionNonce: 3n,
    resolver: "0x04B48A429040bD220157E7A4b1CB46579A1F4750",
    refundToken: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    maxRefundExchangeRate: 20_000_000_000n,
    maxRefundGasOverhead: 500_000n,
    maxRefundAmount: 2n ** 96n - 1n
  }),
  permissionId: zeroHash,
  sessionDigest: zeroHash,
  chains: [{ chainId: 11155111, sessionDigest: zeroHash }],
  ownerSignature: "0x1234",
  signingDomain: "hca"
})

const contracts = (sessionDomain: HcaContracts["sessionDomain"]): HcaContracts => ({
  factory: zeroAddress,
  implementation: zeroAddress,
  validator: zeroAddress,
  upgradeSet: zeroAddress,
  entryPoint: zeroAddress,
  intentExecutor: zeroAddress,
  gasRefundPaymaster: zeroAddress,
  proxyFactory: { address: zeroAddress, proxyLogic: zeroAddress },
  sessionDomain
})

describe("HcaSession", () => {
  it("reads back what toJson wrote, bigints exactly", () => {
    const text = HcaSession.toJson(session)
    const read = HcaSession.fromJsonUnsafe(text)

    assert.instanceOf(read, HcaSession.Session)
    assert.instanceOf(read.terms, HcaSession.Terms)
    assert.deepStrictEqual(read, session)
    assert.include(text, `"maxRefundAmount":"${2n ** 96n - 1n}"`)
  })

  it.effect("refuses text that is not a session with InvalidArgument", () =>
    Effect.gen(function*() {
      const broken = HcaSession.toJson(session).replace(session.hca, "0x12")

      const error = yield* Effect.flip(Effect.fromResult(HcaSessionEffect.fromJson(broken)))

      assert.strictEqual(error.reason._tag, "InvalidArgument")
      assert.throws(() => HcaSession.fromJsonUnsafe("{}"), /not a valid `session`/)
    }))

  it("signs under the deployment's session domain and labels the session with the domain signed (D3, L42)", () => {
    const signed = HcaSessionTypes.signedSession({
      account: session.hca,
      sessionKey: session.sessionKey,
      salt: zeroHash
    })

    for (const domain of ["smart-session", "hca"] as const) {
      const { typedData, signingDomain } = approval(contracts(domain), [{ chainId: 1, session: signed }])

      assert.strictEqual(signingDomain, domain)
      assert.deepStrictEqual(typedData.domain, HcaSessionTypes.domains[domain])
    }
  })

  it.effect("reports a session approved for another chain", () =>
    Effect.gen(function*() {
      const status = yield* HcaSessionEffect.getStatus({ session }).pipe(
        Effect.provide(Ensforge.layer({ chain: mainnet }))
      )

      assert.deepStrictEqual(status, { valid: false, problem: "chain" })
    }))
})
