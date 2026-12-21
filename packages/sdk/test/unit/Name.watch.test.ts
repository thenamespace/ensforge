import { assert, describe, it } from "@effect/vitest"
import { Name } from "@ensforge/sdk"
import type { EnsforgeError } from "@ensforge/sdk"
import * as Effects from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"

import { scriptedClient } from "./event.test-utils.ts"

describe("Name.watch", () => {
  it.effect("fails with InvalidName before any request", () =>
    Effect.gen(function*() {
      const { layer, requests } = scriptedClient(() => null)

      const error = yield* Effect.flip(Stream.runDrain(Effects.Name.watch({ name: "a..eth" }))).pipe(
        Effect.provide(layer)
      )

      assert.strictEqual(error.reason._tag, "InvalidName")
      assert.deepStrictEqual(requests, [])
    }))

  it.effect("fails the stream with the failed head read's ChainError", () =>
    Effect.gen(function*() {
      const { layer } = scriptedClient(() => Promise.reject(new Error("connection refused")))

      const error = yield* Effect.flip(Stream.runDrain(Effects.Name.watch({ name: "nick.eth" }))).pipe(
        Effect.provide(layer)
      )

      assert.deepStrictEqual([error._tag, error.reason._tag, error.operation], [
        "ChainError",
        "RpcRequestFailed",
        "Name.watch"
      ])
    }))

  it.live("reports failed reads to onError in the Promise API and keeps watching", () =>
    Effect.gen(function*() {
      const errors = yield* Queue.unbounded<EnsforgeError.EnsforgeError>()
      const { ens } = scriptedClient(() => Promise.reject(new Error("connection refused")))

      const unwatch = Name.watch(ens, {
        name: "nick.eth",
        pollingInterval: 1,
        onChange: () => {},
        onError: (error) => Queue.offerUnsafe(errors, error)
      })
      const failures = [yield* Queue.take(errors), yield* Queue.take(errors)]
      unwatch()

      assert.deepStrictEqual(failures.map((error) => [error._tag, error.operation]), [
        ["ChainError", "Name.watch"],
        ["ChainError", "Name.watch"]
      ])
    }))
})
