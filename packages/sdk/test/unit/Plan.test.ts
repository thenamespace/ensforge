import { assert, describe, it } from "@effect/vitest"
import { Plan, PlanError } from "@ensforge/sdk"
import { Ensforge, Plan as EffectPlan } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { custom } from "viem"
import { mainnet } from "viem/chains"

const owner = "0x00000000000000000000000000000000000000aa"

const plan = (overrides: Partial<Plan.Plan> = {}): Plan.Plan => ({
  id: "p1",
  operation: "Record.set",
  chainId: 1,
  account: owner,
  steps: [{ id: "set", description: "Set the record", calls: [{ to: owner, data: "0x01", value: 5n }] }],
  calls: [{ to: owner, data: "0x01", value: 5n }],
  requirements: [],
  warnings: [],
  deploys: [],
  ...overrides
})

describe("Plan", () => {
  it("merges plans in order under a new id, keeping step ids unique", () => {
    const merged = Plan.mergeUnsafe([plan(), plan({ id: "p2", operation: "Name.transfer" })])

    assert.notInclude(["p1", "p2"], merged.id)
    assert.strictEqual(merged.operation, "Record.set+Name.transfer")
    assert.deepStrictEqual(merged.steps.map((step) => step.id), ["0.set", "1.set"])
    assert.strictEqual(merged.calls.length, 2)
  })

  it.effect("refuses to merge plans for different chains or accounts", () =>
    Effect.gen(function*() {
      const chain = yield* Effect.flip(Effect.fromResult(EffectPlan.merge([plan(), plan({ chainId: 10 })])))
      const account = yield* Effect.flip(Effect.fromResult(EffectPlan.merge([plan(), plan({ account: undefined })])))

      assert.deepInclude(chain.reason, { _tag: "PlanChainMismatch", expectedChainId: 1, actualChainId: 10 })
      assert.deepInclude(account.reason, { _tag: "PlanAccountMismatch", expected: owner, actual: undefined })
    }))

  it("round-trips a plan and its progress through JSON, bigints and preconditions included", () => {
    const progress: Plan.Progress = {
      plan: plan({
        steps: [{
          id: "wait",
          description: "Wait",
          calls: [],
          waitFor: { seconds: 60n },
          preconditions: [{ description: "unchanged", to: owner, data: "0x12", result: "0x00" }]
        }]
      }),
      status: "pending",
      submitted: { wait: ["0x1234"] },
      bundles: {},
      references: {},
      updatedAt: 1
    }

    assert.deepStrictEqual(Plan.fromJsonUnsafe(Plan.toJson(plan())), plan())
    assert.deepStrictEqual(Plan.progressFromJsonUnsafe(Plan.toJson(progress)), progress)
  })

  it.effect("fails with PlanInvalid on text that is not a plan", () =>
    Effect.gen(function*() {
      const notJson = yield* Effect.flip(Effect.fromResult(EffectPlan.fromJson("{")))
      const badAddress = yield* Effect.flip(
        Effect.fromResult(EffectPlan.fromJson(Plan.toJson(plan()).replace(owner, "0xnot")))
      )

      assert.isTrue(PlanError.isPlanError(notJson))
      assert.strictEqual(notJson.reason._tag, "PlanInvalid")
      assert.strictEqual(badAddress.reason._tag, "PlanInvalid")
    }))

  it("tells plans from other values by shape", () => {
    assert.isTrue(Plan.isPlan(plan()))
    assert.isFalse(Plan.isPlan({ ...plan(), steps: "none" }))
  })

  it("keeps progress in memory by plan id", async () => {
    const storage = Plan.memoryStorage()
    const progress: Plan.Progress = {
      plan: plan(),
      status: "completed",
      submitted: {},
      bundles: {},
      references: {},
      updatedAt: 1
    }

    await storage.set(progress)
    const saved = await storage.get("p1")
    await storage.delete("p1")

    assert.strictEqual(saved, progress)
    assert.deepStrictEqual(await storage.list(), [])
  })

  it("rejects on use where localStorage does not exist", async () => {
    const storage = Plan.localStorage()

    try {
      await storage.list()
      assert.fail("expected list to reject")
    } catch (error) {
      assert.match(String(error), /localStorage is not available/u)
    }
  })

  it.effect("fails with SimulationUnsupported when the RPC lacks eth_simulateV1", () =>
    Effect.gen(function*() {
      const layer = Ensforge.layer({
        chain: mainnet,
        transports: {
          [mainnet.id]: custom({
            request: () => Promise.reject(Object.assign(new Error("Method not found"), { code: -32601 }))
          })
        },
        publicRpc: false
      })

      const error = yield* Effect.flip(EffectPlan.preview({ plan: plan() })).pipe(Effect.provide(layer))

      assert.deepInclude(error, { _tag: "ChainError", code: "SIMULATION_UNSUPPORTED", planId: "p1" })
    }), { meta: { cases: ["F08"] } })
})
