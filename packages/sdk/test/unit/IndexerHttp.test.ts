import { assert, describe, it } from "@effect/vitest"
import { Indexer, IndexerBigname } from "@ensforge/sdk/effect"
import { retryAfter } from "@ensforge/sdk/internal/indexer/http"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Queue from "effect/Queue"
import * as TestClock from "effect/testing/TestClock"

import { fixture, layerWith, makeFakeIndexer } from "./indexer.test-utils.ts"

const status = fixture("bigname", "status")

describe("Indexer HTTP", () => {
  it.effect("retries an unavailable indexer after its Retry-After", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.once("/v1/status", {
        status: 503,
        headers: { "retry-after": "3" },
        body: { error: { code: "overloaded" } }
      })
      server.on("/v1/status", { body: status })

      const read = yield* Indexer.getStatus().pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url }))),
        Effect.forkChild
      )
      yield* Queue.take(server.received)
      yield* TestClock.adjust("3 seconds")
      const answer = yield* Fiber.join(read)

      assert.strictEqual(answer.status, "ready")
      assert.strictEqual(server.requests.length, 2)
    }))

  it("reads Retry-After as seconds or an HTTP date, capped at 30 seconds", () => {
    const now = Date.parse("2026-12-20T00:00:00Z")

    assert.deepStrictEqual(
      [
        retryAfter("3", now),
        retryAfter("Sun, 20 Dec 2026 00:00:05 GMT", now),
        retryAfter("600", now),
        retryAfter("soon", now),
        retryAfter(null, now)
      ],
      [3000, 5000, 30_000, undefined, undefined]
    )
  })

  it.effect("fails with IndexerRateLimited once the retries run out, backing off without Retry-After", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.on("/v1/status", { status: 429, body: { error: { code: "rate_limited", message: "slow down" } } })

      const read = yield* Indexer.getStatus().pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url, retryCount: 1 }))),
        Effect.flip,
        Effect.forkChild
      )
      yield* Queue.take(server.received)
      yield* TestClock.adjust("250 millis")
      yield* Queue.take(server.received)
      const error = yield* Fiber.join(read)

      assert.deepStrictEqual(
        [error._tag === "IndexerError" && error.reason._tag, error.isRetryable, server.requests.length],
        ["IndexerRateLimited", true, 2]
      )
      assert.include(error.message, "HTTP 429")
      assert.include(error.message, "slow down")
    }))

  it.effect("sends the same request again when bigname answers stale", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.once("/v1/status", {
        status: 409,
        body: { error: { code: "stale", message: "retry with the same cursor" } }
      })
      server.on("/v1/status", { body: status })

      const read = yield* Indexer.getStatus().pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url }))),
        Effect.forkChild
      )
      yield* Queue.take(server.received)
      yield* TestClock.adjust("250 millis")
      const answer = yield* Fiber.join(read)

      assert.strictEqual(answer.status, "ready")
      assert.strictEqual(server.requests.length, 2)
    }))

  it.effect("fails at once on a request the indexer rejects", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.on("/v1/status", { status: 400, body: { error: { code: "invalid_input", message: "bad cursor" } } })

      const error = yield* Indexer.getStatus().pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url }))),
        Effect.flip
      )

      assert.deepStrictEqual(
        [error.code, error.isRetryable, server.requests.length],
        ["INDEXER_REQUEST_REJECTED", false, 1]
      )
    }))

  it.effect("fails with IndexerUnavailable when the indexer does not answer in time", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.on("/v1/status", { hang: true })

      const read = yield* Indexer.getStatus().pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url, timeout: 1000, retryCount: 0 }))),
        Effect.flip,
        Effect.forkChild
      )
      yield* Queue.take(server.received)
      yield* TestClock.adjust("1 second")
      const error = yield* Fiber.join(read)

      assert.strictEqual(error.code, "INDEXER_UNAVAILABLE")
      assert.include(error.message, "no answer within 1000 ms")
    }))

  it.effect("fails with IndexerUnavailable when the connection drops", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.on("/v1/status", { reset: true })

      const error = yield* Indexer.getStatus().pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url, retryCount: 0 }))),
        Effect.flip
      )

      assert.strictEqual(error.code, "INDEXER_UNAVAILABLE")
    }))

  it.effect("fails with IndexerResponseInvalid on an answer that is not JSON or not the expected shape", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.once("/v1/status", { text: "<html>" })
      server.once("/v1/status", { body: { data: { status: "ready", chains: { 1: { indexed_block: "many" } } } } })
      const layer = layerWith(IndexerBigname.make({ url: server.url }))

      const errors = yield* Effect.forEach([1, 2], () => Effect.flip(Indexer.getStatus())).pipe(Effect.provide(layer))

      assert.deepStrictEqual(errors.map((error) => error.code), [
        "INDEXER_RESPONSE_INVALID",
        "INDEXER_RESPONSE_INVALID"
      ])
      assert.include(errors[1]?.message, "/status")
    }))

  it.effect("revalidates repeated reads with ETags when the cache is on", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.on("/v1/status", (request) =>
        request.headers["if-none-match"] === "\"v1\""
          ? { status: 304 }
          : { body: status, headers: { etag: "\"v1\"" } })
      const layer = layerWith(IndexerBigname.make({ url: server.url, cache: true }))

      const [first, second] = yield* Effect.forEach([1, 2], () => Indexer.getStatus()).pipe(Effect.provide(layer))

      assert.deepStrictEqual(first, second)
      assert.deepStrictEqual(server.requests.map((request) => request.headers["if-none-match"]), [undefined, "\"v1\""])
    }))

  it.effect("sends the configured headers", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()

      yield* Indexer.getStatus().pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url, headers: { authorization: "Bearer key" } })))
      )

      assert.strictEqual(server.requests[0]?.headers.authorization, "Bearer key")
    }))

  it.effect("keeps credentials in the indexer URL out of error messages", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      const url = server.url.replace("http://", "http://user:secret@")

      const error = yield* Indexer.getStatus().pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url, retryCount: 0 }))),
        Effect.flip
      )

      assert.strictEqual(error.code, "INDEXER_UNAVAILABLE")
      assert.notInclude(error.message, "secret")
    }))
})
