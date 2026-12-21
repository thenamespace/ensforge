import { assert, describe, it } from "@effect/vitest"
import type { Plan } from "@ensforge/sdk"
import { Ensforge, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { mainnet } from "viem/chains"

const alice: `0x${string}` = "0x00000000000000000000000000000000000000aa"
const bob: `0x${string}` = "0x00000000000000000000000000000000000000bb"

const progress = (id: string, account: `0x${string}`, status: Plan.Progress["status"], updatedAt: number) => ({
  plan: {
    id,
    operation: "Test.call",
    chainId: 1,
    account,
    steps: [{ id: "calls", description: "", calls: [{ to: alice, data: "0x01" as const, value: 0n }] }],
    calls: [{ to: alice, data: "0x01" as const, value: 0n }],
    requirements: [],
    warnings: [],
    deploys: []
  },
  status,
  submitted: {},
  bundles: {},
  references: {},
  updatedAt
})

// A client whose storage holds three plans: two of alice's (one pending), one of bob's. The storage is an app's own
// Promise store over a map.
const entries = new Map(
  [progress("old", alice, "pending", 1), progress("new", alice, "completed", 3), progress("bob", bob, "pending", 2)]
    .map((saved): [string, Plan.Progress] => [saved.plan.id, saved])
)
const storage: Plan.Storage = {
  get: async (id) => entries.get(id),
  set: async () => undefined,
  delete: async () => undefined,
  list: async () => [...entries.values()]
}
const layer = Ensforge.layer({ chain: mainnet, storage })

describe("Write progress", () => {
  it.effect("lists saved plans by account and status, most recently changed first", () =>
    Effect.gen(function*() {
      const ids = yield* Effect.gen(function*() {
        const all = yield* Write.listProgress()
        const alices = yield* Write.listProgress({ account: alice })
        const pending = yield* Write.listProgress({ status: "pending" })

        return [all, alices, pending].map((list) => list.map(({ plan }) => plan.id))
      }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(ids, [["new", "bob", "old"], ["new", "old"], ["bob", "old"]])
    }))

  it.effect("fails with PlanNotFound for an id the storage does not have", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Write.getProgress({ id: "missing" }).pipe(Effect.provide(layer)))

      assert.deepInclude(error.reason, { _tag: "PlanNotFound", id: "missing" })
    }))

  it.effect("refuses to reconcile a malformed hash or a step the plan does not have", () =>
    Effect.gen(function*() {
      const hash = `0x${"ab".repeat(32)}` as const

      const errors = yield* Effect.all([
        Effect.flip(Write.reconcile({ id: "old", step: "calls", hash: "0x1234" })),
        Effect.flip(Write.reconcile({ id: "old", step: "approve", hash }))
      ]).pipe(Effect.provide(layer))

      assert.deepStrictEqual(errors.map((error) => [error.reason._tag, Reflect.get(error.reason, "argument")]), [
        ["InvalidArgument", "hash"],
        ["InvalidArgument", "step"]
      ])
    }))
})
