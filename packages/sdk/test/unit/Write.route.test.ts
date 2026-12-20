import { assert, describe, it } from "@effect/vitest"
import { PlanError, Write as PromiseWrite } from "@ensforge/sdk"
import { Ensforge, Write } from "@ensforge/sdk/effect"
import { make } from "@ensforge/sdk/internal/write/write"
import * as Effect from "effect/Effect"
import { privateKeyToAccount } from "viem/accounts"
import { mainnet } from "viem/chains"

const signer = privateKeyToAccount("0x0123456789012345678901234567890123456789012345678901234567890123")
const smartAccount = "0x00000000000000000000000000000000000000bb"
const target = "0x00000000000000000000000000000000000000aa"
const layer = Ensforge.layer({ chain: mainnet, account: signer })
const write = Write.fromCalls({ operation: "Test.call", calls: [{ to: target, data: "0x01" }] })

describe("Write routes", () => {
  it.effect("let a route rewrite the plan, which keeps its id", () =>
    Effect.gen(function*() {
      const plain = yield* Write.prepare(write)
      const via = PromiseWrite.via({
        id: "relayer",
        prepare: async (plan) => ({ ...plan, id: "replaced", operation: `relayed:${plan.operation}` })
      })

      const routed = yield* Write.prepare(write, { via })

      assert.strictEqual(routed.operation, "relayed:Test.call")
      assert.notStrictEqual(routed.id, "replaced")
      assert.notStrictEqual(routed.id, plain.id)
    }).pipe(Effect.provide(layer)))

  it.effect("ask a route's sender once per plan, however many writes read it", () =>
    Effect.gen(function*() {
      let asked = 0
      const via = Write.via({ id: "account", sender: () => Effect.sync(() => (asked++, smartAccount)) })
      const readsSender = make({
        operation: "Test.sender",
        options: undefined,
        plan: ({ sender }) =>
          Effect.map(sender, (address) => ({
            id: "p",
            operation: "Test.sender",
            chainId: 1,
            steps: [{ id: "s", description: "", calls: [{ to: address ?? target, data: "0x", value: 0n }] }],
            calls: [{ to: address ?? target, data: "0x", value: 0n }],
            requirements: [],
            warnings: [],
            deploys: []
          })),
        value: () => undefined
      })

      const plan = yield* Write.prepare([readsSender, readsSender], { via })

      assert.strictEqual(asked, 1)
      assert.deepStrictEqual(plan.calls.map(({ to }) => to), [smartAccount, smartAccount])
    }).pipe(Effect.provide(layer)))

  it.effect("turn a Promise route's foreign rejection into RouteFailed, and pass an ensforge error through", () =>
    Effect.gen(function*() {
      const boom = new Error("relayer down")
      const stale = new PlanError.PlanError({ reason: new PlanError.PlanStale({}) })
      const failing = (rejection: unknown) =>
        PromiseWrite.via({ id: "relayer", prepare: () => Promise.reject(rejection) })

      const foreign = yield* Effect.flip(Write.prepare(write, { via: failing(boom) }))
      const passed = yield* Effect.flip(Write.prepare(write, { via: failing(stale) }))

      assert.deepInclude(foreign.reason, { _tag: "RouteFailed", via: "relayer", cause: boom })
      assert.strictEqual(passed, stale)
    }).pipe(Effect.provide(layer)))

  it.effect("refuse a route on another chain than the client's", () =>
    Effect.gen(function*() {
      const onBase = Write.fromCalls({ chainId: 8453, calls: [{ to: target, data: "0x01" }] })

      const error = yield* Effect.flip(Write.prepare(onBase, { via: Write.via({ id: "relayer" }) }))

      assert.strictEqual(error.reason._tag, "UnsupportedOnDeployment")
    }).pipe(Effect.provide(layer)))
})
