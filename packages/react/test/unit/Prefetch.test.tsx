import { assert, describe, it } from "@effect/vitest"
import {
  EnsforgeProvider,
  HydrationBoundary,
  Prefetch,
  Read,
  useInfiniteRead,
  useRead,
  useSuspenseRead
} from "@ensforge/react"
import { Ensforge } from "@ensforge/sdk"
import type { IndexerModel } from "@ensforge/sdk"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as React from "react"
import { renderToString } from "react-dom/server"
import { prerender } from "react-dom/static"
import { mainnet } from "viem/chains"

import { actUntil, hydrate, render } from "../render.test-utils.ts"

const client = Ensforge.make({ chain: mainnet })

// A read of the app's own, as `Read.make` allows: it counts its calls and answers with `answer`.
const counted = <A, E = never>(key: string, answer: Effect.Effect<A, E>) => {
  const calls = { count: 0 }
  const read = Read.make({
    key,
    run: (_: { readonly id: string }) => Effect.suspend(() => (calls.count++, answer))
  })

  return { read, calls }
}

// Renders a read's value, or its status, and completes `seen` once the value is there.
function Show<A>(props: {
  readonly read: Read.Read<{ readonly id: string }, A, unknown>
  readonly seen?: Deferred.Deferred<A> | undefined
}) {
  const { data, status } = useRead(props.read, { id: "a" })

  React.useEffect(() => {
    if (status === "success" && props.seen !== undefined) Deferred.doneUnsafe(props.seen, Exit.succeed(data as A))
  }, [status, data, props.seen])

  return <span>{status === "success" ? String(data) : status}</span>
}

const Suspended = (props: { readonly read: Read.Read<{ readonly id: string }, string, never> }) => (
  <span>{useSuspenseRead(props.read, { id: "a" }).data}</span>
)

const page = (state: Prefetch.DehydratedState, children: React.ReactNode) => (
  <EnsforgeProvider client={client}>
    <HydrationBoundary state={state}>{children}</HydrationBoundary>
  </EnsforgeProvider>
)

const prefetched = Effect.fnUntraced(function*<A, E>(read: Read.Read<{ readonly id: string }, A, E>) {
  const prefetch = Prefetch.make()
  yield* Effect.promise(() => Prefetch.read(prefetch, client, read, { id: "a" }))

  return Prefetch.dehydrate(prefetch)
})

describe("Prefetch", () => {
  it.effect("sends values as plain JSON, bigints and bytes included, that hydrate as they were", () =>
    Effect.gen(function*() {
      const { read } = counted(
        "test.json",
        Effect.succeed({ price: 5n, data: new Uint8Array([1, 2]), note: undefined })
      )
      const seen = yield* Deferred.make<{ readonly price: bigint; readonly data: Uint8Array }>()

      const state = yield* prefetched(read)
      // Regression: Next.js rejects props with `undefined` fields, such as a settled read's `resultPromise`.
      const json = JSON.parse(JSON.stringify(state))
      yield* render(page(json, <Show read={read} seen={seen} />))
      const value = yield* actUntil(Deferred.await(seen))

      assert.deepStrictEqual(json, state)
      assert.deepStrictEqual(value, { price: 5n, data: new Uint8Array([1, 2]) })
    }))

  // A name's owner picks its text keys, and an indexer returns all of them.
  it.effect("sends text records named like the codec's own tags as they are", () =>
    Effect.gen(function*() {
      const texts = { "~bigint": "hello", "~bytes": "0xab", "~object": "5", url: "https://ens.domains" }
      const { read } = counted("test.tags", Effect.succeed({ texts, block: 5n }))
      const seen = yield* Deferred.make<{ readonly texts: typeof texts; readonly block: bigint }>()

      yield* render(page(yield* prefetched(read), <Show read={read} seen={seen} />))
      const value = yield* actUntil(Deferred.await(seen))

      assert.deepStrictEqual(value, { texts, block: 5n })
    }))

  it.effect("does not send failures or defects, so the browser reads them again", () =>
    Effect.gen(function*() {
      const failed = counted("test.failure", Effect.fail("unavailable"))
      const died = counted("test.defect", Effect.die("down"))
      const prefetch = Prefetch.make()

      yield* Effect.promise(() => Prefetch.read(prefetch, client, failed.read, { id: "a" }))
      yield* Effect.promise(() => Prefetch.read(prefetch, client, died.read, { id: "a" }))

      assert.deepStrictEqual(Prefetch.dehydrate(prefetch), [])
    }))

  it.effect("renders prefetched reads with their values, and others as loading, without reading", () =>
    Effect.gen(function*() {
      const first = counted("test.prefetched", Effect.succeed("nick.eth"))
      const other = counted("test.other", Effect.succeed("other.eth"))
      const list = counted<IndexerModel.Page<string>>("Indexer.test", Effect.never)
      const Names = () => <span>{useInfiniteRead(list.read, { id: "a" }).isLoading ? "loading list" : "list"}</span>

      const state = yield* prefetched(first.read)
      const html = renderToString(page(state, [
        <Show key="first" read={first.read} />,
        <Show key="other" read={other.read} />,
        <Names key="list" />
      ]))

      assert.strictEqual(html, "<span>nick.eth</span><span>loading</span><span>loading list</span>")
      assert.deepStrictEqual([first.calls.count, other.calls.count, list.calls.count], [1, 0, 0])
    }))

  // Regression: a Suspense read that was not prefetched suspended on the server forever, so the page never finished.
  it.effect("renders the fallback of a Suspense read that was not prefetched, and finishes", () =>
    Effect.gen(function*() {
      const { read, calls } = counted("test.suspense", Effect.succeed("nick.eth"))

      const { prelude } = yield* Effect.promise(() =>
        prerender(
          page(
            [],
            <React.Suspense fallback={<i>fallback</i>}>
              <Suspended read={read} />
            </React.Suspense>
          ),
          {
            onError: () => undefined
          }
        )
      )
      const html = yield* Effect.promise(() => new Response(prelude).text())

      assert.include(html, "<i>fallback</i>")
      assert.strictEqual(calls.count, 0)
    }))

  it.effect("hydrates the server's HTML without a mismatch, and reads in the browser only what was not prefetched", () =>
    Effect.gen(function*() {
      const first = counted("test.hydrated", Effect.succeed("nick.eth"))
      const other = counted("test.missing", Effect.succeed("other.eth"))
      const seen = yield* Deferred.make<string>()
      const state = yield* prefetched(first.read)
      const tree = page(state, [
        <Show key="first" read={first.read} />,
        <Show key="other" read={other.read} seen={seen} />
      ])

      const { container, errors } = yield* hydrate(renderToString(tree), tree)
      yield* actUntil(Deferred.await(seen))

      assert.deepStrictEqual(errors, [])
      assert.strictEqual(container.innerHTML, "<span>nick.eth</span><span>other.eth</span>")
      assert.deepStrictEqual([first.calls.count, other.calls.count], [1, 1])
    }))

  it.effect("streams reads still loading as promises that settle in the browser", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const { read } = counted("test.streamed", Effect.as(Deferred.await(gate), "nick.eth"))
      const seen = yield* Deferred.make<string>()
      const prefetch = Prefetch.make()
      void Prefetch.read(prefetch, client, read, { id: "a" })

      const state = Prefetch.dehydrate(prefetch, { streaming: true })
      const { container } = yield* render(page(state, <Show read={read} seen={seen} />))
      const before = container.innerHTML
      yield* Deferred.succeed(gate, undefined)
      yield* actUntil(Deferred.await(seen))

      // Streamed state holds promises, which only a promise-aware serializer can send.
      assert.instanceOf(state[0]?.resultPromise, Promise)
      assert.throws(() => structuredClone(state))
      assert.strictEqual(before, "<span>loading</span>")
      assert.strictEqual(container.innerHTML, "<span>nick.eth</span>")
    }))
})
