import { assert, describe, it } from "@effect/vitest"
import * as Effects from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"

import { scriptedClient } from "./event.test-utils.ts"

const head = "0x64"

describe("Event.get", () => {
  it.effect("fails with InvalidArgument when fromBlock is after a numeric toBlock, before any request", () =>
    Effect.gen(function*() {
      const { layer, requests } = scriptedClient(() => head)

      const effect = yield* Effect.flip(Effects.Event.get({ name: "nick.eth", fromBlock: 10n, toBlock: 9n })).pipe(
        Effect.provide(layer)
      )

      assert.deepStrictEqual(requests, [])
      assert.strictEqual(effect._tag, "InputError")
      assert.strictEqual(effect.reason._tag, "InvalidArgument")
      assert.strictEqual(Reflect.get(effect.reason, "argument"), "fromBlock")
      assert.strictEqual(effect.operation, "Event.get")
    }))

  it.effect("fails with InvalidArgument when fromBlock is after the latest block, reading only the head", () =>
    Effect.gen(function*() {
      const { layer, requests } = scriptedClient(() => head)

      const error = yield* Effect.flip(Effects.Event.get({ name: "nick.eth", fromBlock: 101n })).pipe(
        Effect.provide(layer)
      )

      assert.deepStrictEqual(requests, ["eth_blockNumber"])
      assert.strictEqual(error.reason._tag, "InvalidArgument")
    }))

  it.effect("fails with InputError for an invalid name, a negative fromBlock or a request budget below one", () =>
    Effect.gen(function*() {
      const { layer, requests } = scriptedClient(() => head)

      const errors = yield* Effect.all([
        Effect.flip(Effects.Event.get({ name: "a..eth", fromBlock: 1n })),
        Effect.flip(Effects.Event.get({ name: "nick.eth", fromBlock: -1n })),
        Effect.flip(Effects.Event.get({ name: "nick.eth", fromBlock: 1n, maxRequests: 0 }))
      ]).pipe(Effect.provide(layer))

      assert.deepStrictEqual(requests, [])
      assert.deepStrictEqual(errors.map((error) => error.reason._tag), [
        "InvalidName",
        "InvalidArgument",
        "InvalidArgument"
      ])
    }))
})
