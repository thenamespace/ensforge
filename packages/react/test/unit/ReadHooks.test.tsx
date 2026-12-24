import { assert, describe, it } from "@effect/vitest"
import {
  EnsforgeProvider,
  Read,
  ReadErrorResetBoundary,
  type ReadResult,
  useAddress,
  useInvalidate,
  useRead,
  useReadErrorReset,
  useReads,
  useRecords,
  useSuspenseRead,
  useText
} from "@ensforge/react"
import { Ensforge } from "@ensforge/sdk"
import { Ensforge as EnsforgeService } from "@ensforge/sdk/effect"
import * as Arr from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as React from "react"
import { act } from "react"
import { renderToString } from "react-dom/server"
import { mainnet } from "viem/chains"

import { renderHook } from "../hook.test-utils.tsx"
import { actUntil, render } from "../render.test-utils.ts"
import { switchingClient } from "./switchingClient.test-utils.ts"

const alice = "0x00000000000000000000000000000000000a11ce"
const bob = "0x0000000000000000000000000000000000000b0b"

const client = (options?: Partial<Ensforge.Ensforge.Options>) => Ensforge.make({ chain: mainnet, ...options })
const provided = (ens: Ensforge.Ensforge) => (children: React.ReactNode) => (
  <EnsforgeProvider client={ens}>{children}</EnsforgeProvider>
)

// A read of the app's own, as `Read.make` allows: it records the options of each call and answers with `answer`, given
// the call's number (from 1).
const counted = <O, A, E = never>(key: string, answer: (options: O, call: number) => Effect.Effect<A, E>) => {
  const calls: Array<O> = []
  const read = Read.make({
    key,
    run: (options: O) =>
      Effect.suspend(() => {
        calls.push(options)

        return answer(options, calls.length)
      })
  })

  return { read, calls }
}

// A read that answers when the test says so, so a test sees it loading first.
const held = (key: string, value: string) => {
  const answer = Deferred.makeUnsafe<string>()
  const read = Read.make({ key, run: (_: { readonly name: string }) => Deferred.await(answer) })

  return { read, answer: Deferred.succeed(answer, value) }
}

const accountRead = Read.make({
  key: "test.account",
  run: (_: { readonly name: string }) => Effect.map(EnsforgeService.Ensforge, (ens) => ens.account)
})

describe("useRead", () => {
  it.effect("goes from loading to success", () =>
    Effect.gen(function*() {
      const { read, answer } = held("test.loading", "nick.eth!")
      const hook = yield* renderHook(() => useRead(read, { name: "nick.eth" }), undefined, provided(client()))

      assert.strictEqual(hook.current().status, "loading")
      yield* answer
      const result = yield* hook.until((result) => result.status === "success")

      assert.strictEqual(result.data, "nick.eth!")
    }))

  it.effect.each(
    [
      ["undefined options", undefined, {}],
      ["enabled: false", { name: "a.eth" }, { enabled: false }]
    ] as const
  )("stays idle without reading with %s", ([, options, config]) =>
    Effect.gen(function*() {
      const { read, calls } = counted("test.idle", (_: { readonly name: string }) => Effect.succeed(1))
      const hook = yield* renderHook(() => useRead(read, options, config), undefined, provided(client()))

      assert.strictEqual(hook.current().status, "idle")
      assert.strictEqual(calls.length, 0)
    }))

  it.effect("reports the read's typed error", () =>
    Effect.gen(function*() {
      const failure = { _tag: "NameError", reason: { code: "NAME_NOT_FOUND" } } as const
      const { read } = counted("test.error", (_: { readonly name: string }) => Effect.fail(failure))
      const hook = yield* renderHook(() => useRead(read, { name: "a.eth" }), undefined, provided(client()))

      const result = yield* hook.until((result) => result.status === "error")

      assert.deepStrictEqual(result.error, failure)
    }))

  it("fails clearly outside a provider", () => {
    const { read } = counted("test.outside", (_: { readonly name: string }) => Effect.succeed(1))
    const Outside = () => useRead(read, { name: "a.eth" }).status

    assert.throws(() => renderToString(<Outside />), /EnsforgeProvider/)
  })

  it.effect("reads with a client of its config without a provider", () =>
    Effect.gen(function*() {
      const hook = yield* renderHook(
        () => useRead(accountRead, { name: "a.eth" }, { client: client({ account: alice }) }),
        undefined,
        (children) => children
      )

      const result = yield* hook.until((result) => result.status === "success")

      assert.strictEqual(result.data, alice)
    }))
})

describe("a wallet that switches accounts", () => {
  it.effect("renders its hooks again, with the new account's answer", () =>
    Effect.gen(function*() {
      const { client: ens, switchTo } = switchingClient(alice)
      const hook = yield* renderHook(() => useRead(accountRead, { name: "a.eth" }), undefined, provided(ens))
      const before = yield* hook.until((result) => result.status === "success")

      yield* actUntil(Effect.sync(() => switchTo(bob)))

      assert.strictEqual(before.data, alice)
      assert.strictEqual(hook.current().data, bob)
    }))
})

describe("named read hooks", () => {
  // An invalid name fails without a request. A failure is read again only when the hook mounts again, and each read
  // fails with an error of its own.
  it.effect.each(
    [
      ["useAddress", () => useAddress({ name: "a..eth" })],
      ["useRecords", () => useRecords({ name: "a..eth", texts: ["url"] })],
      ["useText", () => useText({ name: "a..eth", key: "url" })]
    ] as const
  )("%s does not read a failure again when it renders again", ([, use]) =>
    Effect.gen(function*() {
      const hook = yield* renderHook((): ReadResult<unknown, unknown> => use(), undefined, provided(client()))
      const failed = yield* hook.until((result) => result.status === "error")

      yield* hook.rerender(undefined)

      assert.strictEqual(hook.current().error, failed.error)
      assert.isFalse(hook.current().isRefreshing)
    }))
})

describe("useReads", () => {
  it.effect("returns one result per read, in order", () =>
    Effect.gen(function*() {
      const { read } = counted(
        "test.reads",
        (options: { readonly name: string }) => Effect.succeed(options.name.length)
      )
      const hook = yield* renderHook(
        () => useReads([[read, { name: "a.eth" }], [read, { name: "abc.eth" }]] as const),
        undefined,
        provided(client())
      )

      const results = yield* hook.until((results) => Arr.every(results, (result) => result.status === "success"))

      assert.deepStrictEqual(Arr.map(results, (result) => result.data), [5, 7])
    }))

  // Regression: the reads were rebuilt only when their keys changed, so a new client or new freshness kept the old
  // atoms.
  it.effect("reads with the client it is given now", () =>
    Effect.gen(function*() {
      const hook = yield* renderHook(
        (ens: Ensforge.Ensforge) => useReads([[accountRead, { name: "a.eth" }]] as const, { client: ens }),
        client({ account: alice }),
        provided(client())
      )
      yield* hook.until(([result]) => result.data === alice)

      yield* hook.rerender(client({ account: bob }))
      const [result] = yield* hook.until(([result]) => result.data === bob)

      assert.strictEqual(result.data, bob)
    }))

  it.effect("applies freshness it is given later", () =>
    Effect.gen(function*() {
      const polled = yield* Deferred.make<void>()
      const { read, calls } = counted("test.later", (options: { readonly name: string }, call) =>
        Effect.sync(() => {
          if (call === 3) Deferred.doneUnsafe(polled, Effect.void)

          return options.name
        }))
      const hook = yield* renderHook(
        (refetchInterval: number | undefined) => useReads([[read, { name: "a.eth" }]] as const, { refetchInterval }),
        undefined as number | undefined,
        provided(client())
      )
      yield* hook.until(([result]) => result.status === "success")

      yield* hook.rerender(10)
      yield* actUntil(Deferred.await(polled))

      assert.strictEqual(calls.length, 3)
    }))
})

describe("useInvalidate", () => {
  it.effect("reads the reads of a name again", () =>
    Effect.gen(function*() {
      const { read } = counted("test.invalidate", (_: { readonly name: string }, call) => Effect.succeed(call))
      const hook = yield* renderHook(
        () => ({ read: useRead(read, { name: "alice.eth" }), invalidate: useInvalidate() }),
        undefined,
        provided(client())
      )
      yield* hook.until(({ read }) => read.data === 1)

      hook.current().invalidate({ names: ["Alice.eth"] })
      const { read: result } = yield* hook.until(({ read }) => read.data === 2)

      assert.strictEqual(result.data, 2)
    }))
})

// An error boundary that shows a retry button, and calls `onReset` when it is clicked.
class Boundary extends React.Component<
  { readonly children: React.ReactNode; readonly onReset?: (() => void) | undefined },
  { readonly failed: boolean }
> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    if (!this.state.failed) return this.props.children

    return (
      <button
        onClick={() => {
          this.props.onReset?.()
          this.setState({ failed: false })
        }}
      >
        retry
      </button>
    )
  }
}

const ResettingBoundary = (props: { readonly children: React.ReactNode }) => {
  const { reset } = useReadErrorReset()

  return <Boundary onReset={reset}>{props.children}</Boundary>
}

// Renders the read's value in `<p>`, behind Suspense, inside `boundary`.
const suspended = Effect.fnUntraced(
  function*(
    read: Read.Read<{ readonly name: string }, string, unknown>,
    boundary: (children: React.ReactNode) => React.ReactNode
  ) {
    const Url = () => <p>{useSuspenseRead(read, { name: "a.eth" }).data}</p>
    const ens = client()
    // The provider commits before the read renders. Inside `act`, a first render that suspends commits nothing, so a
    // failure after it makes React render the root again from scratch, with a new cache.
    const { container, rerender } = yield* render(<EnsforgeProvider client={ens} />)
    yield* rerender(
      <EnsforgeProvider client={ens}>
        {boundary(
          <React.Suspense fallback="loading">
            <Url />
          </React.Suspense>
        )}
      </EnsforgeProvider>
    )
    // Waits, inside `act`, until the page shows `label`.
    const shows = (label: string) =>
      actUntil(Effect.suspend(() => {
        if (container.textContent?.includes(label)) return Effect.void

        const done = Deferred.makeUnsafe<void>()
        const observer = new MutationObserver(() => {
          if (container.textContent?.includes(label)) Deferred.doneUnsafe(done, Effect.void)
        })
        observer.observe(container, { childList: true, subtree: true, characterData: true })

        return Effect.ensuring(Deferred.await(done), Effect.sync(() => observer.disconnect()))
      }))
    const click = (label: string) =>
      Effect.promise(() =>
        act(async () => {
          const buttons = Array.from(container.querySelectorAll("button"))
          Arr.findFirst(buttons, (button) => button.textContent === label).pipe(
            Option.map((button) => button.click())
          )
        })
      )

    return { shows, click }
  }
)

// React logs errors its boundaries catch; these tests throw on purpose.
const quietly = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      const error = console.error
      console.error = () => undefined

      return error
    }),
    () => effect,
    (error) => Effect.sync(() => (console.error = error))
  )

describe("useSuspenseRead", () => {
  // Regression: the failure stayed cached, so a reset boundary threw it again.
  it.effect("reads again after its error boundary is reset", () =>
    quietly(Effect.gen(function*() {
      const { read, calls } = counted("test.flaky", (_: { readonly name: string }, call) =>
        call === 1 ? Effect.fail("blip") : Effect.succeed("ok"))
      const page = yield* suspended(read, (children) => (
        <ReadErrorResetBoundary>
          {({ reset }) => <Boundary onReset={reset}>{children}</Boundary>}
        </ReadErrorResetBoundary>
      ))
      yield* page.shows("retry")

      yield* page.click("retry")
      yield* page.shows("ok")

      assert.strictEqual(calls.length, 2)
    })))

  it.effect("reads again after the app-wide reset, without a reset boundary", () =>
    quietly(Effect.gen(function*() {
      const { read, calls } = counted("test.flaky.app", (_: { readonly name: string }, call) =>
        call === 1 ? Effect.fail("blip") : Effect.succeed("ok"))
      const page = yield* suspended(read, (children) => <ResettingBoundary>{children}</ResettingBoundary>)
      yield* page.shows("retry")

      yield* page.click("retry")
      yield* page.shows("ok")

      assert.strictEqual(calls.length, 2)
    })))

  // React renders a throwing component again before the boundary commits, and a boundary that resets without calling
  // `reset` renders it again after: neither may read again.
  it.effect("throws the cached failure again until reset is called", () =>
    quietly(Effect.gen(function*() {
      const { read, calls } = counted("test.down", (_: { readonly name: string }) => Effect.fail("down"))
      const page = yield* suspended(read, (children) => (
        <ReadErrorResetBoundary>
          <Boundary>{children}</Boundary>
        </ReadErrorResetBoundary>
      ))
      yield* page.shows("retry")

      yield* page.click("retry")
      yield* page.shows("retry")

      assert.strictEqual(calls.length, 1)
    })))
})
