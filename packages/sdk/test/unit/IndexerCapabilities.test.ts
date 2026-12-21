import { assert, describe, it } from "@effect/vitest"
import { Indexer, IndexerBigname, IndexerGoldsky } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as TestClock from "effect/testing/TestClock"
import { sepolia } from "viem/chains"

import { fixture, layerWith, makeFakeIndexer, notFound, type Read } from "./indexer.test-utils.ts"

const probes = (paths: ReadonlyArray<string>) => paths.filter((path) => !path.startsWith("/v1/names/"))

describe("Indexer capabilities", () => {
  it.effect("fails with IndexerUnsupported when the indexer serves ENS on another chain than the client's", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()

      const error = yield* Indexer.getName({ name: "nick.eth" }).pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url }), sepolia)),
        Effect.flip
      )

      assert.strictEqual(error.code, "INDEXER_UNSUPPORTED")
      assert.include(error.message, "not on the client's chain 11155111")
      assert.notInclude(server.requests.map(({ path }) => path), "/v1/names/nick.eth")
    }))

  it.effect("fails with IndexerUnsupported for Basenames while bigname does not index Base", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()

      const error = yield* Indexer.getName({ name: "jesse.base.eth" }).pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url }))),
        Effect.flip
      )

      assert.strictEqual(error.code, "INDEXER_UNSUPPORTED")
      assert.include(error.message, "does not index basenames yet (chain 8453)")
    }))

  it.effect("reads Basenames on Base from an indexer that indexes it", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer("goldsky")
      server.on("/v2/names/jesse.base.eth", { body: fixture("goldsky", "name-jesse") })

      const name = yield* Indexer.getName({ name: "jesse.base.eth" }).pipe(
        Effect.provide(layerWith(IndexerGoldsky.make({ url: server.url })))
      )

      assert.strictEqual(name?.name, "jesse.base.eth")
      assert.strictEqual(name?.indexer, "goldsky")
      assert.strictEqual(server.requests.at(-1)?.query.get("namespace"), "basenames")
    }))

  it.effect("caches /status for five minutes on the Clock, and namespaces for an hour", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      const layer = layerWith(IndexerBigname.make({ url: server.url }))
      const read = Indexer.getName({ name: "nick.eth" }).pipe(Effect.provide(layer))

      yield* read
      yield* read
      yield* TestClock.adjust("5 minutes")
      yield* read
      yield* TestClock.adjust("55 minutes")
      yield* read

      assert.deepStrictEqual(probes(server.requests.map(({ path }) => path)), [
        "/v1/namespaces/ens",
        "/v1/status",
        "/v1/status",
        "/v1/namespaces/ens",
        "/v1/status"
      ])
    }))

  it.effect("asks a failed probe again on the next read", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.once("/v1/status", { status: 500, body: { error: { code: "internal_error" } } })
      const layer = layerWith(IndexerBigname.make({ url: server.url, retryCount: 0 }))

      const first = yield* Indexer.getName({ name: "nick.eth" }).pipe(Effect.provide(layer), Effect.flip)
      yield* Indexer.getName({ name: "nick.eth" }).pipe(Effect.provide(layer))

      assert.strictEqual(first.code, "INDEXER_UNAVAILABLE")
      assert.deepStrictEqual(probes(server.requests.map(({ path }) => path)), [
        "/v1/namespaces/ens",
        "/v1/status",
        "/v1/status"
      ])
    }))

  it.effect("reads through a server without /status or /namespaces without checking", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.on("/v1/status", notFound)
      server.on("/v1/namespaces/ens", notFound)
      server.on("/v1/names/nick.eth", { body: fixture("bigname", "name-nick") })

      const name = yield* Indexer.getName({ name: "nick.eth" }).pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url })))
      )

      assert.strictEqual(name?.name, "nick.eth")
    }))

  it.effect("fails with IndexerUnsupported for snapshots and finality Goldsky cannot read, before any request", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer("goldsky")
      const layer = layerWith(IndexerGoldsky.make({ url: server.url }))

      const errors = yield* Effect.forEach(
        <ReadonlyArray<Read>> [
          Indexer.getName({ name: "nick.eth", at: { token: "abc" } }),
          Indexer.getRecords({ name: "nick.eth", finality: "finalized" }),
          Indexer.getResolvers({ roleHolder: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5" })
        ],
        (read) => Effect.flip(read)
      ).pipe(Effect.provide(layer))

      assert.deepStrictEqual(errors.map((error) => error.code), [
        "INDEXER_UNSUPPORTED",
        "INDEXER_UNSUPPORTED",
        "INDEXER_UNSUPPORTED"
      ])
      assert.deepStrictEqual(server.requests, [])
    }))

  it.effect("fails with IndexerUnsupported when bigname predates resolvers by role holder", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()

      const error = yield* Indexer.getResolvers({ roleHolder: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5" }).pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url }))),
        Effect.flip
      )

      assert.strictEqual(error.code, "INDEXER_UNSUPPORTED")
    }))

  it.effect("fails with IndexerUnsupported on a chain without a public host", () =>
    Effect.gen(function*() {
      const error = yield* Indexer.getStatus().pipe(
        Effect.provide(layerWith(IndexerGoldsky.make(), sepolia)),
        Effect.flip
      )

      assert.strictEqual(error.code, "INDEXER_UNSUPPORTED")
      assert.include(error.message, "no public host for chain 11155111")
    }))
})
