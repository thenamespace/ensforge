import { assert, describe, it } from "@effect/vitest"
import * as Effects from "@ensforge/sdk/effect"
import { makeScanner, scanLogs } from "@ensforge/sdk/internal/event/scan"
import * as Reader from "@ensforge/sdk/internal/rpc/reader"
import * as Effect from "effect/Effect"
import { pad, RpcRequestError } from "viem"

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

  // The error viem throws when a provider answers 200 with a JSON-RPC error. Its message holds the request, here for a
  // name whose node contains "429".
  const node = pad("0x429")
  const refusal = (code: number, message: string) =>
    new RpcRequestError({
      body: { method: "eth_getLogs", params: [{ topics: [null, node] }] },
      error: { code, message },
      url: "https://rpc.example"
    })
  const scanWith = Effect.fnUntraced(function*(answer: (attempt: number) => unknown) {
    const { ens, requests } = scriptedClient(() => answer(requests.length))
    const reader = yield* Effect.fromResult(Reader.make(ens, {}, { operation: "Event.get" }))
    const query = { address: ["0x00000000000000000000000000000000000000aa"], topics: [null, node] } as const
    const result = yield* Effect.result(
      scanLogs(makeScanner(reader, 100), [query], { fromBlock: 1n, toBlock: 4n })
    )

    return { requests, result }
  })

  it.effect("splits a range the provider refuses as too wide, whatever the request spells", () =>
    Effect.gen(function*() {
      const { requests, result } = yield* scanWith((attempt) => {
        if (attempt === 1) throw refusal(-32602, "block range is too wide (max 1000)")

        return []
      })

      assert.strictEqual(result._tag, "Success")
      assert.strictEqual(requests.length, 3)
    }))

  it.effect.each(
    [
      ["compute units", 429, "Your app has exceeded its compute units per second capacity"],
      ["a daily quota", -32005, "daily request count exceeded"]
    ] as const
  )(
    "fails with RateLimited after one request when the provider refuses for %s",
    ([_, code, message]) =>
      Effect.gen(function*() {
        const { requests, result } = yield* scanWith(() => {
          throw refusal(code, message)
        })

        assert.strictEqual(result._tag === "Failure" && result.failure.reason._tag, "RateLimited")
        assert.strictEqual(requests.length, 1)
      })
  )
})
