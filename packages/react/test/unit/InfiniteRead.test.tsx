import { assert, describe, it } from "@effect/vitest"
import { EnsforgeProvider, Read, useInfiniteRead } from "@ensforge/react"
import { Ensforge } from "@ensforge/sdk"
import * as Effect from "effect/Effect"
import type * as React from "react"
import { act } from "react"
import { mainnet } from "viem/chains"

import { renderHook } from "../hook.test-utils.tsx"

const provided = (children: React.ReactNode) => (
  <EnsforgeProvider client={Ensforge.make({ chain: mainnet })}>{children}</EnsforgeProvider>
)

// A paged read of the app's own: two pages, `a b` then `c`, following the cursor.
const paged = (key: string) => {
  const calls: Array<string | undefined> = []
  const read = Read.make({
    key,
    run: (options: { readonly name: string; readonly cursor?: string | undefined }) =>
      Effect.sync(() => {
        calls.push(options.cursor)

        return options.cursor === "2"
          ? { items: ["c"], cursor: null, hasMore: false, totalCount: null }
          : { items: ["a", "b"], cursor: "2", hasMore: true, totalCount: null }
      })
  })

  return { read, calls }
}

describe("useInfiniteRead", () => {
  it.effect("loads the first page, then the next on loadMore", () =>
    Effect.gen(function*() {
      const { read } = paged("test.pages")
      const hook = yield* renderHook(() => useInfiniteRead(read, { name: "ens.eth" }), undefined, provided)
      const first = yield* hook.until((result) => result.items.length === 2)
      assert.isTrue(first.hasMore)

      yield* Effect.promise(() => act(async () => first.loadMore()))
      const last = yield* hook.until((result) => result.items.length === 3)

      assert.deepStrictEqual(last.items, ["a", "b", "c"])
      assert.isFalse(last.hasMore)
    }))

  it.effect.each(
    [
      ["undefined options", undefined, {}],
      ["enabled: false", { name: "ens.eth" }, { enabled: false }]
    ] as const
  )("stays empty without loading with %s", ([, options, config]) =>
    Effect.gen(function*() {
      const { read, calls } = paged("test.pages.idle")
      const hook = yield* renderHook(() => useInfiniteRead(read, options, config), undefined, provided)

      const result = hook.current()

      assert.deepStrictEqual(result.items, [])
      assert.isFalse(result.isLoading)
      assert.isFalse(result.hasMore)
      assert.strictEqual(calls.length, 0)
    }))
})
