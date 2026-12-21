import { assert, describe, it } from "@effect/vitest"
import { Indexer as PromiseIndexer, InputError } from "@ensforge/sdk"
import { Indexer } from "@ensforge/sdk/effect"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"

import { clientWith, layerWith, type Read } from "./indexer.test-utils.ts"

const empty = { items: [], cursor: null, hasMore: false, totalCount: null }

describe("Indexer.make and Indexer.fromPromise", () => {
  it.effect("fills an answer's missing metadata and reports the adapter's id", () =>
    Effect.gen(function*() {
      const indexer = Indexer.make({
        id: "custom",
        key: "custom:eu",
        getSubnames: () => Effect.succeed({ ...empty, indexer: "spoofed", completeness: "partial" })
      })

      const page = yield* Indexer.getSubnames({ name: "nick.eth" }).pipe(Effect.provide(layerWith(indexer)))

      assert.deepStrictEqual(page, {
        asOf: null,
        snapshots: {},
        asOfToken: null,
        completeness: "partial",
        unsupportedReason: null,
        unsupportedFields: [],
        origin: null,
        ...empty,
        indexer: "custom"
      })
      assert.deepStrictEqual([indexer.id, indexer.key, Indexer.isIndexer(indexer), Indexer.isIndexer({})], [
        "custom",
        "custom:eu",
        true,
        false
      ])
      assert.deepStrictEqual(indexer.toJSON(), { _id: "Indexer", id: "custom", key: "custom:eu" })
    }))

  it.effect("fails with IndexerResponseInvalid for an answer that is not an object, null or a page without items", () =>
    Effect.gen(function*() {
      const indexer = Indexer.make({
        id: "broken",
        getStatus: () => Effect.succeed(null as never),
        getSubnames: () => Effect.succeed({ ...empty, items: "none" } as never),
        getPrimaryName: () => Effect.succeed("nick.eth" as never)
      })

      const errors = yield* Effect.forEach(
        <ReadonlyArray<Read>> [
          Indexer.getStatus(),
          Indexer.getSubnames({ name: "nick.eth" }),
          Indexer.getPrimaryName({ address: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5" })
        ],
        (read) => Effect.flip(read)
      ).pipe(Effect.provide(layerWith(indexer)))

      assert.deepStrictEqual(errors.map((error) => error.code), [
        "INDEXER_RESPONSE_INVALID",
        "INDEXER_RESPONSE_INVALID",
        "INDEXER_RESPONSE_INVALID"
      ])
    }))

  it("fails a rejected Promise adapter with IndexerUnavailable, and keeps the ensforge errors it rejects with", async () => {
    const cause = new Error("connection refused")
    const own = new InputError.InputError({ reason: new InputError.InvalidName({ input: "x" }) })
    const indexer = PromiseIndexer.fromPromise({
      id: "promise",
      getStatus: () => Promise.reject(cause),
      getSubnames: () => Promise.reject(own)
    })
    const ens = clientWith(indexer)

    const unavailable = await PromiseIndexer.getStatus(ens).then(() => undefined, (error) => error)
    const kept = await PromiseIndexer.getSubnames(ens, { name: "nick.eth" }).then(() => undefined, (error) => error)

    assert.deepStrictEqual([unavailable?.code, unavailable?.reason.cause], ["INDEXER_UNAVAILABLE", cause])
    assert.strictEqual(kept, own)
  })

  it.effect("aborts a Promise adapter's signal when the read is interrupted", () =>
    Effect.gen(function*() {
      const started = yield* Deferred.make<AbortSignal>()
      const indexer = PromiseIndexer.fromPromise({
        id: "slow",
        getStatus: (_query, { signal }) => {
          Deferred.doneUnsafe(started, Effect.succeed(signal))

          return new Promise(() => {})
        }
      })

      const read = yield* Indexer.getStatus().pipe(Effect.provide(layerWith(indexer)), Effect.forkChild)
      const signal = yield* Deferred.await(started)
      yield* Fiber.interrupt(read)

      assert.isTrue(signal.aborted)
    }))

  it("rejects with the signal's reason when the Promise read is aborted", async () => {
    const controller = new AbortController()
    const indexer = PromiseIndexer.fromPromise({ id: "slow", getStatus: () => new Promise(() => {}) })

    const read = PromiseIndexer.getStatus(clientWith(indexer), { signal: controller.signal })
    controller.abort(new Error("stop"))

    const error = await read.then(() => undefined, (failure) => failure)
    assert.strictEqual(error?.message, "stop")
  })
})
