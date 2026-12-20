import { assert, describe, it } from "@effect/vitest"
import { refreshAfterWrite } from "@ensforge/react/internal/refresh"
import { reactivity, reactivityKeys } from "@ensforge/react/internal/subjects"
import { Ensforge, Indexer } from "@ensforge/sdk"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as TestClock from "effect/testing/TestClock"
import type { TransactionReceipt } from "viem"
import { mainnet } from "viem/chains"

describe("refreshAfterWrite", () => {
  // Regression: an indexer without a status was polled for a minute before its reads refreshed.
  it.effect("refreshes the reads of an indexer without a status after 5 seconds", () =>
    Effect.gen(function*() {
      const registry = AtomRegistry.make()
      const client = Ensforge.make({
        chain: mainnet,
        indexer: Indexer.make({ id: "no-status", getName: () => Effect.succeed(null) })
      })
      const refreshed: Array<string> = []
      AsyncResult.getOrThrow(registry.get(reactivity)).registerUnsafe(
        reactivityKeys({ names: ["alice.eth"], addresses: [], chainId: mainnet.id, indexer: true }),
        () => refreshed.push("alice.eth")
      )
      const plan = {
        id: "plan-1",
        operation: "Test.write",
        chainId: mainnet.id,
        steps: [],
        calls: [],
        requirements: [],
        warnings: [],
        deploys: [],
        touches: { names: ["alice.eth"], addresses: [] }
      }
      const receipts = [{ blockNumber: 10n } as TransactionReceipt]

      const fiber = yield* Effect.forkChild(refreshAfterWrite(registry, client, plan, receipts))
      yield* TestClock.adjust("5 seconds")
      yield* Fiber.join(fiber)

      assert.deepStrictEqual(refreshed, ["alice.eth"])
    }))
})
