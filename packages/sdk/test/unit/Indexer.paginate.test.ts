import { assert, describe, it } from "@effect/vitest"
import { Indexer as PromiseIndexer } from "@ensforge/sdk"
import { Indexer } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"

import { clientWith, layerWith } from "./indexer.test-utils.ts"

// Three pages of subnames, one name each; the cursor is the next page's number.
const paged = (cursors: Array<string | undefined>) =>
  PromiseIndexer.make({
    id: "paged",
    getSubnames: (query) => {
      cursors.push(query.cursor)
      const page = Number(query.cursor ?? "0")

      return Effect.succeed({
        items: [{ name: `${page}.nick.eth` }] as never,
        cursor: page < 2 ? String(page + 1) : null,
        hasMore: page < 2,
        totalCount: null
      })
    }
  })

describe("Indexer.paginate", () => {
  it(
    "follows cursors until the last page, and stops requesting on break",
    async () => {
      const cursors: Array<string | undefined> = []
      const ens = clientWith(paged(cursors))
      const load = (options: PromiseIndexer.getSubnames.Parameters) => PromiseIndexer.getSubnames(ens, options)

      const all: Array<string> = []
      for await (const page of PromiseIndexer.paginate(load, { name: "nick.eth" })) {
        all.push(...page.items.map((item) => item.name))
      }
      const first: Array<string> = []
      for await (const page of PromiseIndexer.paginate(load, { name: "nick.eth", cursor: "1" })) {
        first.push(...page.items.map((item) => item.name))
        break
      }

      assert.deepStrictEqual(all, ["0.nick.eth", "1.nick.eth", "2.nick.eth"])
      assert.deepStrictEqual(first, ["1.nick.eth"])
      assert.deepStrictEqual(cursors, [undefined, "1", "2", "1"])
    }
  )

  it.effect("streams the pages, loading each only when pulled", () =>
    Effect.gen(function*() {
      const cursors: Array<string | undefined> = []

      const pages = yield* Indexer.paginate(Indexer.getSubnames, { name: "nick.eth" }).pipe(
        Stream.take(2),
        Stream.runCollect,
        Effect.provide(layerWith(paged(cursors)))
      )

      assert.deepStrictEqual(pages.map((page) => page.items[0]?.name), ["0.nick.eth", "1.nick.eth"])
      assert.deepStrictEqual(cursors, [undefined, "1"])
    }))
})
