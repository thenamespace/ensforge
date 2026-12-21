import { assert, describe, it } from "@effect/vitest"
import { Event } from "@ensforge/sdk"
import type { EnsforgeError } from "@ensforge/sdk"
import * as Effects from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"

import { scriptedClient } from "./event.test-utils.ts"

// The head never moves, so every poll is one `eth_blockNumber` and no history read.
const head = "0x64"
const watch = Effects.Event.watch({ name: "nick.eth", pollingInterval: "1 second" })

describe("Event.watch", () => {
  it.effect("polls the latest block once per interval, and not before it passes", () =>
    Effect.gen(function*() {
      const polled = yield* Queue.unbounded<string>()
      const { layer, requests } = scriptedClient((method) => {
        Queue.offerUnsafe(polled, method)

        return head
      })

      yield* watch.pipe(Stream.runDrain, Effect.provide(layer), Effect.forkChild)
      yield* Queue.take(polled)
      for (let tick = 0; tick < 3; tick += 1) {
        yield* TestClock.adjust("1 second")
        yield* Queue.take(polled)
      }

      assert.deepStrictEqual(requests, Array(4).fill("eth_blockNumber"))
    }))

  it.effect("starts no poll while one is still running", () =>
    Effect.gen(function*() {
      const polled = yield* Queue.unbounded<string>()
      let release = () => {}
      const slow = new Promise<string>((resolve) => (release = () => resolve(head)))
      const { layer, requests } = scriptedClient((method) => {
        Queue.offerUnsafe(polled, method)

        return requests.length === 2 ? slow : head
      })

      yield* watch.pipe(Stream.runDrain, Effect.provide(layer), Effect.forkChild)
      yield* Queue.take(polled)
      yield* TestClock.adjust("1 second")
      yield* Queue.take(polled)
      yield* TestClock.adjust("10 seconds")
      yield* Effect.yieldNow

      assert.strictEqual(requests.length, 2)
      release()
    }))

  it.effect("fails the stream with the failed poll's ChainError", () =>
    Effect.gen(function*() {
      const { layer } = scriptedClient(() => Promise.reject(new Error("connection refused")))

      const error = yield* Effect.flip(Stream.runDrain(watch)).pipe(Effect.provide(layer))

      assert.strictEqual(error._tag, "ChainError")
      assert.strictEqual(error.reason._tag, "RpcRequestFailed")
      assert.strictEqual(error.operation, "Event.watch")
    }))

  it.effect("stops polling once the fiber is interrupted", () =>
    Effect.gen(function*() {
      const polled = yield* Queue.unbounded<string>()
      const { layer, requests } = scriptedClient((method) => {
        Queue.offerUnsafe(polled, method)

        return head
      })

      const fiber = yield* watch.pipe(Stream.runDrain, Effect.provide(layer), Effect.forkChild)
      yield* Queue.take(polled)
      yield* Fiber.interrupt(fiber)
      yield* TestClock.adjust("10 seconds")

      assert.strictEqual(requests.length, 1)
    }))

  it.effect("fails with InvalidName before any request", () =>
    Effect.gen(function*() {
      const { layer, requests } = scriptedClient(() => head)

      const error = yield* Effect.flip(Stream.runDrain(Effects.Event.watch({ name: "a..eth" }))).pipe(
        Effect.provide(layer)
      )

      assert.strictEqual(error.reason._tag, "InvalidName")
      assert.deepStrictEqual(requests, [])
    }))

  it.live("reports failed polls to onError in the Promise API and keeps polling", () =>
    Effect.gen(function*() {
      const errors = yield* Queue.unbounded<EnsforgeError.EnsforgeError>()
      const polled = yield* Queue.unbounded<string>()
      const { ens, requests } = scriptedClient((method) => {
        Queue.offerUnsafe(polled, method)

        return requests.length <= 2 ? Promise.reject(new Error("connection refused")) : head
      })

      const unwatch = Event.watch(ens, {
        name: "nick.eth",
        pollingInterval: 1,
        onEvents: () => {},
        onError: (error) => Queue.offerUnsafe(errors, error)
      })
      const failures = [yield* Queue.take(errors), yield* Queue.take(errors)]
      // The third poll is the first to succeed: the failures did not stop the watch.
      yield* Effect.repeat(Queue.take(polled), { times: 2 })
      unwatch()

      assert.deepStrictEqual(failures.map((error) => [error._tag, error.operation]), [
        ["ChainError", "Event.watch"],
        ["ChainError", "Event.watch"]
      ])
    }))

  it.live("reports an invalid name to onError once in the Promise API", () =>
    Effect.gen(function*() {
      const errors = yield* Queue.unbounded<EnsforgeError.EnsforgeError>()
      const { ens, requests } = scriptedClient(() => head)

      Event.watch(ens, { name: "a..eth", onEvents: () => {}, onError: (error) => Queue.offerUnsafe(errors, error) })
      const error = yield* Queue.take(errors)

      assert.strictEqual(error._tag, "InputError")
      assert.deepStrictEqual(requests, [])
    }))
})
