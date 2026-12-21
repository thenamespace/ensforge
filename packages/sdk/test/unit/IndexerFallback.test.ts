import { assert, describe, it } from "@effect/vitest"
import { Indexer, IndexerError, IndexerFallback } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"

import { layerWith } from "./indexer.test-utils.ts"

const fail = (reason: IndexerError.Reason) => Effect.fail(new IndexerError.IndexerError({ reason }))

const status = (id: string) => Indexer.make({ id, getStatus: () => Effect.succeed({ status: "ready", chains: {} }) })

// An indexer whose subnames come in pages of one, with cursors it issues, and that records the cursors it is given.
const paging = (id: string, cursors: Array<string | undefined>) =>
  Indexer.make({
    id,
    getSubnames: (query) => {
      cursors.push(query.cursor)

      return Effect.succeed({
        items: [],
        cursor: query.cursor === undefined ? "next" : null,
        hasMore: query.cursor === undefined,
        totalCount: null,
        asOfToken: "token"
      })
    }
  })

describe("IndexerFallback", () => {
  it.effect("asks the next indexer when one is unavailable, rate limiting, behind or does not serve the read", () =>
    Effect.gen(function*() {
      const failing = [
        new IndexerError.IndexerUnavailable({}),
        new IndexerError.IndexerRateLimited({}),
        new IndexerError.IndexerBehind({}),
        new IndexerError.IndexerUnsupported({})
      ].map((reason, index) => Indexer.make({ id: `down${index}`, getStatus: () => fail(reason) }))
      const indexer = IndexerFallback.make([Indexer.make({ id: "none" }), ...failing, status("up")])

      const answer = yield* Indexer.getStatus().pipe(Effect.provide(layerWith(indexer)))

      assert.strictEqual(answer.indexer, "up")
      assert.strictEqual(indexer.id, "fallback(none, down0, down1, down2, down3, up)")
    }))

  it.effect("answers a not found without asking the next indexer", () =>
    Effect.gen(function*() {
      let asked = false
      const indexer = IndexerFallback.make([
        Indexer.make({ id: "first", getName: () => Effect.succeed(null) }),
        Indexer.make({
          id: "second",
          getName: () => Effect.sync(() => (asked = true)).pipe(Effect.as(null))
        })
      ])

      const name = yield* Indexer.getName({ name: "nick.eth" }).pipe(Effect.provide(layerWith(indexer)))

      assert.isNull(name)
      assert.isFalse(asked)
    }))

  it.effect("moves on only for the reasons in `on`", () =>
    Effect.gen(function*() {
      const indexer = IndexerFallback.make(
        [
          Indexer.make({ id: "unsupported", getStatus: () => fail(new IndexerError.IndexerUnsupported({})) }),
          status("up")
        ],
        { on: ["unavailable"] }
      )

      const error = yield* Indexer.getStatus().pipe(Effect.provide(layerWith(indexer)), Effect.flip)

      assert.strictEqual(error.code, "INDEXER_UNSUPPORTED")
    }))

  it.effect("fails with the last failure that is not IndexerUnsupported when every indexer fails", () =>
    Effect.gen(function*() {
      const indexer = IndexerFallback.make([
        Indexer.make({ id: "a", getStatus: () => fail(new IndexerError.IndexerRateLimited({ indexer: "a" })) }),
        Indexer.make({ id: "b", getStatus: () => fail(new IndexerError.IndexerUnsupported({ indexer: "b" })) })
      ])

      const error = yield* Indexer.getStatus().pipe(Effect.provide(layerWith(indexer)), Effect.flip)

      assert.strictEqual(error.code, "INDEXER_RATE_LIMITED")
      assert.strictEqual(error.operation, "Indexer.getStatus")
    }))

  it.effect("sends the next page and snapshot reads back to the indexer that issued the cursor or token", () =>
    Effect.gen(function*() {
      const first: Array<string | undefined> = []
      const second: Array<string | undefined> = []
      const indexer = IndexerFallback.make([
        Indexer.make({ id: "down", getSubnames: () => fail(new IndexerError.IndexerUnavailable({})) }),
        paging("up", first),
        paging("spare", second)
      ])
      const layer = layerWith(indexer)

      const page = yield* Indexer.getSubnames({ name: "nick.eth" }).pipe(Effect.provide(layer))
      const next = yield* Indexer.getSubnames({ name: "nick.eth", cursor: page.cursor ?? "" }).pipe(
        Effect.provide(layer)
      )

      assert.deepStrictEqual([page.cursor, page.asOfToken, page.indexer], ["f1:next", "f1:token", "up"])
      assert.deepStrictEqual(first, [undefined, "next"])
      assert.deepStrictEqual(second, [])
      assert.isNull(next.cursor)
    }))

  it.effect("fails with IndexerUnsupported for a cursor whose indexer does not serve the read", () =>
    Effect.gen(function*() {
      const indexer = IndexerFallback.make([status("a"), status("b")])

      const error = yield* Indexer.getName({ name: "nick.eth", at: { token: "f1:abc" } }).pipe(
        Effect.provide(layerWith(indexer)),
        Effect.flip
      )

      assert.strictEqual(error.code, "INDEXER_UNSUPPORTED")
    }))

  it("throws for an indexer ensforge did not make", () => {
    const fake = { id: "fake", key: "fake" } as unknown as Indexer.Indexer

    assert.throws(() => IndexerFallback.make([fake]), TypeError)
  })
})
