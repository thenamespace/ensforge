import { assert, describe, expect, it } from "@effect/vitest"
import { ChainError } from "@ensforge/sdk"
import { run } from "@ensforge/sdk/internal/run"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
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
