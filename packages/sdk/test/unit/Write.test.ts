import { assert, describe, it } from "@effect/vitest"
import { Ensforge, Records, Registration, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { privateKeyToAccount } from "viem/accounts"
import { mainnet } from "viem/chains"

const signer = privateKeyToAccount("0x0123456789012345678901234567890123456789012345678901234567890123")
const other = "0x00000000000000000000000000000000000000aa"
const call = (data: `0x${string}`) => Write.fromCalls({ operation: `Test.${data}`, calls: [{ to: other, data }] })

describe("Write", () => {
  it("keys writes by operation and options, whatever their field order", () => {
    const set = (options: Parameters<typeof Records.set>[0]) => Write.key(Records.set(options))

    assert.strictEqual(
      set({ name: "a.eth", texts: { url: "x", name: "A" } }),
      set({ texts: { name: "A", url: "x" }, name: "a.eth", resolver: undefined })
    )
    assert.strictEqual(set({ name: "a.eth" }), "Records.set:{\"name\":\"a.eth\"}")
    assert.notStrictEqual(set({ name: "a.eth", texts: { url: "x" } }), set({ name: "a.eth", texts: { url: "y" } }))
    assert.notStrictEqual(Write.key(call("0x01")), Write.key(Write.fromCalls({ calls: [{ to: other, data: "0x01" }] })))
    assert.notStrictEqual(
      Write.key(Registration.renew({ names: "a.eth", duration: 1n })),
      Write.key(Registration.renew({ names: "a.eth", duration: 2n }))
    )
  })

  it.effect("plans calls on the ENS chain for the client's account, value 0 unless given", () =>
    Effect.gen(function*() {
      const plan = yield* Write.prepare(call("0x01")).pipe(
        Effect.provide(Ensforge.layer({ chain: mainnet, account: signer }))
      )

      assert.deepInclude(plan, { operation: "Test.0x01", chainId: 1, account: signer.address })
      assert.deepStrictEqual(plan.calls, [{ to: other, data: "0x01", value: 0n }])
    }))

  it.effect("merges a tuple of writes into one plan, in order", () =>
    Effect.gen(function*() {
      const plan = yield* Write.prepare([call("0x01"), call("0x02")]).pipe(
        Effect.provide(Ensforge.layer({ chain: mainnet }))
      )

      assert.strictEqual(plan.operation, "Test.0x01+Test.0x02")
      assert.deepStrictEqual(plan.calls.map(({ data }) => data), ["0x01", "0x02"])
    }))

  it.effect("fails with WalletNotConfigured without a wallet or local account", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(
        Write.send(call("0x01")).pipe(Effect.provide(Ensforge.layer({ chain: mainnet })))
      )

      assert.strictEqual(error._tag, "WalletError")
      assert.strictEqual(error.reason._tag, "WalletNotConfigured")
    }), { meta: { cases: ["M:D12"] } })

  it.effect("refuses a plan prepared for another account", () =>
    Effect.gen(function*() {
      const plan = yield* Write.prepare(call("0x01"), { account: other }).pipe(
        Effect.provide(Ensforge.layer({ chain: mainnet }))
      )

      const error = yield* Effect.flip(
        Write.send(plan).pipe(Effect.provide(Ensforge.layer({ chain: mainnet, account: signer })))
      )

      assert.deepInclude(error.reason, { _tag: "PlanAccountMismatch", expected: other, actual: signer.address })
    }))

  it.effect("refuses a plan with nothing to send", () =>
    Effect.gen(function*() {
      const write = Write.fromCalls({ calls: [] })

      const error = yield* Effect.flip(
        Write.send(write).pipe(Effect.provide(Ensforge.layer({ chain: mainnet, account: signer })))
      )

      assert.strictEqual(error.reason._tag, "PlanInvalid")
    }))
})
