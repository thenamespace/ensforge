import { assert, describe, expect, it } from "@effect/vitest"
import { ChainError } from "@ensforge/sdk"
import { run, subscribe } from "@ensforge/sdk/internal/run"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import { HttpRequestError } from "viem"

class Refused extends Data.TaggedError("Refused")<{}> {}

describe("run", () => {
  it("resolves with the effect's value", async () => {
    assert.strictEqual(await run(Effect.succeed(1)), 1)
  })

  it("rejects with the identical error instance the effect fails with", async () => {
    const error = new Refused()

    await expect(run(Effect.fail(error))).rejects.toBe(error)
  })

  it("rejects with a defect as it was thrown", async () => {
    const defect = new TypeError("bug")

    await expect(run(Effect.die(defect))).rejects.toBe(defect)
  })

  it("rejects with the ensforge error a viem error that escaped as a defect stands for", async () => {
    const defect = new HttpRequestError({ url: "https://rpc.example", status: 503 })

    const error = await run(Effect.die(defect)).catch((error: unknown) => error)

    assert.isTrue(ChainError.isChainError(error))
    assert.strictEqual(Reflect.get(error as object, "cause").cause, defect)
  })

  it("rejects with the signal's reason and runs nothing when the signal is already aborted", async () => {
    const controller = new AbortController()
    const reason = new Error("stopped")
    let ran = false
    controller.abort(reason)

    await expect(run(Effect.sync(() => (ran = true)), { signal: controller.signal })).rejects.toBe(reason)
    assert.isFalse(ran)
  })

  it("rejects with the signal's reason when the signal aborts a running effect", async () => {
    const controller = new AbortController()
    const reason = new Error("stopped")
    const started = Effect.runSync(Deferred.make<void>())

    const pending = run(Deferred.succeed(started, undefined).pipe(Effect.andThen(Effect.never)), {
      signal: controller.signal
    })
    await Effect.runPromise(Deferred.await(started))
    controller.abort(reason)

    await expect(pending).rejects.toBe(reason)
  })
})

describe("subscribe", () => {
  it.live("calls onItem with each element in order, and onError with the identical error that ends the stream", () =>
    Effect.gen(function*() {
      const items = yield* Queue.unbounded<number>()
      const errors = yield* Queue.unbounded<unknown>()
      const error = new Refused()

      subscribe(Stream.make(1, 2, 3).pipe(Stream.concat(Stream.fail(error))), {
        onItem: (item) => Queue.offerUnsafe(items, item),
        onError: (failure) => Queue.offerUnsafe(errors, failure)
      })
      const failure = yield* Queue.take(errors)

      assert.strictEqual(failure, error)
      assert.deepStrictEqual(yield* Queue.takeAll(items), [1, 2, 3])
    }))

  it.live("reports a viem error that escaped as a defect as the ensforge error it stands for", () =>
    Effect.gen(function*() {
      const errors = yield* Queue.unbounded<unknown>()

      subscribe(Stream.die(new HttpRequestError({ url: "https://rpc.example", status: 503 })), {
        onItem: () => {},
        onError: (failure) => Queue.offerUnsafe(errors, failure)
      })
      const failure = yield* Queue.take(errors)

      assert.isTrue(ChainError.isChainError(failure))
    }))

  it.live("interrupts the stream when unsubscribed, running its finalizers without calling onError", () =>
    Effect.gen(function*() {
      const started = yield* Queue.unbounded<void>()
      const stopped = yield* Queue.unbounded<void>()
      const calls: Array<string> = []

      const unsubscribe = subscribe(
        Stream.fromEffect(Queue.offer(started, undefined)).pipe(
          Stream.concat(Stream.never),
          Stream.ensuring(Queue.offer(stopped, undefined))
        ),
        { onItem: () => calls.push("item"), onError: () => calls.push("error") }
      )
      yield* Queue.take(started)
      unsubscribe()
      yield* Queue.take(stopped)

      assert.deepStrictEqual(calls, ["item"])
    }))
})
