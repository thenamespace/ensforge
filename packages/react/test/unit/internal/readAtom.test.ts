import { assert, describe, it, vi } from "@effect/vitest"
import { Read } from "@ensforge/react"
import { pagesAtom } from "@ensforge/react/internal/pagesAtom"
import { readAtom } from "@ensforge/react/internal/readAtom"
import { invalidate } from "@ensforge/react/internal/subjects"
import { Ensforge } from "@ensforge/sdk"
import { Ensforge as EnsforgeService } from "@ensforge/sdk/effect"
import * as Arr from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import { mainnet } from "viem/chains"

import { switchingClient } from "../switchingClient.test-utils.ts"

const alice = "0x00000000000000000000000000000000000a11ce"
const bob = "0x0000000000000000000000000000000000000b0b"

const client = (options?: Partial<Ensforge.Ensforge.Options>) => Ensforge.make({ chain: mainnet, ...options })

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

// A registry whose scheduled work (removing unmounted atoms) runs when the test flushes it, including the work that
// work schedules: removing an atom schedules the removal of the atoms it read.
const flushedRegistry = () => {
  const tasks: Array<() => void> = []
  const registry = AtomRegistry.make({ scheduleTask: (task) => (tasks.push(task), () => undefined) })
  const flush = () => {
    while (tasks.length > 0) Arr.forEach(tasks.splice(0), (task) => task())
  }

  return { registry, flush }
}

describe("readAtom", () => {
  it.effect("is one atom, and one request, per client chain and account, read and options", () =>
    Effect.gen(function*() {
      const { read, calls } = counted("test.one", (options: { name: string }) => Effect.succeed(options.name))
      const registry = AtomRegistry.make()

      const first = readAtom(client(), read, { name: "Nick.eth" }, {})
      registry.mount(first)
      registry.mount(readAtom(client(), read, { name: "nick.eth", blockTag: undefined } as { name: string }, {}))
      yield* AtomRegistry.getResult(registry, first)

      assert.strictEqual(first, readAtom(client(), read, { name: "nick.eth" }, {}))
      assert.strictEqual(calls.length, 1)
    }))

  // Regression: a client of another account on the same chain got the first account's answer.
  it.effect("keeps the reads of clients of other accounts apart", () =>
    Effect.gen(function*() {
      const account = Read.make({
        key: "test.account",
        run: (_: { name: string }) => Effect.map(EnsforgeService.Ensforge, (ens) => ens.account)
      })
      const registry = AtomRegistry.make()
      const aliceRead = readAtom(client({ account: alice }), account, { name: "a.eth" }, {})
      const bobRead = readAtom(client({ account: bob }), account, { name: "a.eth" }, {})
      registry.mount(aliceRead)
      registry.mount(bobRead)

      assert.strictEqual(yield* AtomRegistry.getResult(registry, aliceRead), alice)
      assert.strictEqual(yield* AtomRegistry.getResult(registry, bobRead), bob)
    }))

  it.effect("reads for the account it is cached under only while the wallet has that account", () =>
    Effect.gen(function*() {
      const { client: ens, switchTo } = switchingClient(alice)
      const account = Read.make({
        key: "test.switchedAccount",
        run: (_: { name: string }) => Effect.map(EnsforgeService.Ensforge, (ens) => ens.account)
      })
      const registry = AtomRegistry.make()
      const aliceRead = readAtom(ens, account, { name: "a.eth" }, {})
      registry.mount(aliceRead)
      yield* AtomRegistry.getResult(registry, aliceRead)

      switchTo(bob)
      const bobRead = readAtom(ens, account, { name: "a.eth" }, {})
      registry.mount(bobRead)
      invalidate(registry, ens, { names: ["a.eth"], addresses: [], chainId: mainnet.id, indexer: false })
      const asBob = yield* AtomRegistry.getResult(registry, bobRead, { suspendOnWaiting: true })
      switchTo(alice)
      const asAlice = yield* AtomRegistry.getResult(registry, aliceRead, { suspendOnWaiting: true })

      assert.strictEqual(asBob, bob)
      assert.strictEqual(asAlice, alice)
    }))

  // Regression: a `Duration` serialized through its `toJSON`, so the read kept no freshness; later, field order and
  // bigints (nanoseconds) made equal settings distinct.
  it("reads equal freshness in any form or field order as one atom", () => {
    const { read } = counted("test.fresh", (options: { name: string }) => Effect.succeed(options.name))
    const ens = client()
    const of = (freshness: Parameters<typeof readAtom>[3]) => readAtom(ens, read, { name: "a.eth" }, freshness)

    assert.strictEqual(of({ staleTime: Duration.seconds(30) }), of({ staleTime: 30_000 }))
    assert.strictEqual(of({ staleTime: 1_000_000_000n }), of({ staleTime: "1 second" }))
    assert.strictEqual(of({ staleTime: 5000, idleTTL: 1000 }), of({ idleTTL: 1000, staleTime: 5000 }))
    assert.strictEqual(of({ idleTTL: Duration.infinity }), of({ idleTTL: "forever" }))
    assert.notStrictEqual(of({ staleTime: 5000 }), of({}))
  })

  // Regression: the first hook's freshness applied to every hook of a read.
  it.effect("polls for a hook that asks to, beside one that does not", () =>
    Effect.gen(function*() {
      const polled = yield* Deferred.make<void>()
      const { read, calls } = counted("test.poll", (options: { name: string }, call) =>
        Effect.sync(() => {
          if (call === 3) Deferred.doneUnsafe(polled, Effect.void)

          return options.name
        }))
      const registry = AtomRegistry.make()
      const plain = readAtom(client(), read, { name: "a.eth" }, {})
      registry.mount(plain)
      yield* AtomRegistry.getResult(registry, plain)

      registry.mount(readAtom(client(), read, { name: "a.eth" }, { refetchInterval: 10 }))
      yield* Deferred.await(polled)

      assert.strictEqual(calls.length, 3)
    }))

  // Regression: refreshing through a hook whose freshness differed from the first did nothing.
  it.effect("reads again when refreshed through any hook's atom", () =>
    Effect.gen(function*() {
      const { read, calls } = counted("test.refresh", (options: { name: string }) => Effect.succeed(options.name))
      const registry = AtomRegistry.make()
      const first = readAtom(client(), read, { name: "a.eth" }, { staleTime: 5000 })
      const second = readAtom(client(), read, { name: "a.eth" }, { idleTTL: "10 minutes" })
      registry.mount(first)
      registry.mount(second)
      yield* AtomRegistry.getResult(registry, first)

      registry.refresh(second)
      yield* AtomRegistry.getResult(registry, first, { suspendOnWaiting: true })

      assert.strictEqual(calls.length, 2)
    }))

  // Regression: `Duration.infinity` reached `setTimeout`, which polled without pause.
  it.effect("reads an infinite interval as never poll", () =>
    Effect.gen(function*() {
      const polled = yield* Deferred.make<void>()
      const { read, calls } = counted("test.infinity", (options: { name: string }) =>
        Effect.sync(() => {
          if (Arr.filter(calls, (call) => call.name === "b.eth").length === 3) {
            Deferred.doneUnsafe(polled, Effect.void)
          }

          return options.name
        }))
      const registry = AtomRegistry.make()
      registry.mount(
        readAtom(client(), read, { name: "a.eth" }, {
          refetchInterval: Duration.infinity,
          staleTime: Duration.infinity
        })
      )
      registry.mount(readAtom(client(), read, { name: "b.eth" }, { refetchInterval: 10 }))

      yield* Deferred.await(polled)

      assert.strictEqual(Arr.filter(calls, (call) => call.name === "a.eth").length, 1)
    }))

  it.effect("runs Effect reads and keeps their typed failures", () =>
    Effect.gen(function*() {
      const { read } = counted("test.fail", (_: { name: string }) => Effect.fail({ _tag: "Nope" as const }))
      const registry = AtomRegistry.make()
      const atom = readAtom(client(), read, { name: "a.eth" }, {})
      registry.mount(atom)

      const error = yield* Effect.flip(AtomRegistry.getResult(registry, atom))

      assert.deepStrictEqual(error, { _tag: "Nope" })
      assert.isTrue(AsyncResult.isFailure(registry.get(atom)))
    }))

  it.effect("interrupts a read in flight when it is refreshed", () =>
    Effect.gen(function*() {
      const started = yield* Deferred.make<void>()
      const interrupted = yield* Deferred.make<void>()
      const { read, calls } = counted("test.slow", (_: { name: string }) =>
        Deferred.succeed(started, undefined).pipe(
          Effect.andThen(Effect.never),
          Effect.onInterrupt(() => Deferred.succeed(interrupted, undefined))
        ))
      const registry = AtomRegistry.make()
      const atom = readAtom(client(), read, { name: "a.eth" }, {})
      registry.mount(atom)
      yield* Deferred.await(started)

      registry.refresh(atom)
      yield* Deferred.await(interrupted)

      assert.strictEqual(calls.length, 2)
    }))
})

describe("failed reads", () => {
  // Regression: a failure stayed cached for the idle TTL, so mounting again showed the same error.
  it.effect("are read again when the read mounts again", () =>
    Effect.gen(function*() {
      const { read, calls } = counted("test.flaky", (_: { name: string }, call) =>
        call === 1 ? Effect.fail("blip") : Effect.succeed("ok"))
      const { registry, flush } = flushedRegistry()
      const atom = readAtom(client(), read, { name: "a.eth" }, {})
      const unmount = registry.mount(atom)
      yield* Effect.flip(AtomRegistry.getResult(registry, atom))
      unmount()
      flush()

      registry.mount(atom)
      const value = yield* AtomRegistry.getResult(registry, atom, { suspendOnWaiting: true })

      assert.strictEqual(value, "ok")
      assert.strictEqual(calls.length, 2)
    }))
})

describe("unused reads", () => {
  it.effect("are kept forever with an infinite idle TTL, and read again after a finite one", () =>
    Effect.gen(function*() {
      const { read, calls } = counted("test.idle", (options: { name: string }) => Effect.succeed(options.name))
      const { registry, flush } = flushedRegistry()
      const kept = readAtom(client(), read, { name: "kept.eth" }, { idleTTL: Duration.infinity })
      const evicted = readAtom(client(), read, { name: "evicted.eth" }, { idleTTL: "1 minute" })
      const unmountKept = registry.mount(kept)
      const unmountEvicted = registry.mount(evicted)
      yield* AtomRegistry.getResult(registry, kept)
      yield* AtomRegistry.getResult(registry, evicted)

      // The registry evicts idle atoms on `setTimeout` and `Date.now`: fake timers move them a year on.
      vi.useFakeTimers()
      unmountKept()
      unmountEvicted()
      flush()
      vi.advanceTimersByTime(Duration.toMillis(Duration.days(365)))
      flush()
      vi.useRealTimers()
      registry.mount(kept)
      registry.mount(evicted)
      yield* AtomRegistry.getResult(registry, evicted)

      assert.deepStrictEqual(Arr.map(calls, (call) => call.name), ["kept.eth", "evicted.eth", "evicted.eth"])
    }))
})

describe("invalidate", () => {
  it.effect("reads again the reads of the given names, and only those", () =>
    Effect.gen(function*() {
      const { read, calls } = counted("test.names", (options: { name: string }) => Effect.succeed(options.name))
      const ens = client()
      const registry = AtomRegistry.make()
      const aliceRead = readAtom(ens, read, { name: "alice.eth" }, {})
      registry.mount(aliceRead)
      registry.mount(readAtom(ens, read, { name: "bob.eth" }, {}))
      yield* AtomRegistry.getResult(registry, aliceRead)

      invalidate(registry, ens, { names: ["Alice.eth"], addresses: [], chainId: mainnet.id, indexer: false })
      yield* AtomRegistry.getResult(registry, aliceRead, { suspendOnWaiting: true })

      assert.deepStrictEqual(Arr.map(calls, (call) => call.name), ["alice.eth", "bob.eth", "alice.eth"])
    }))

  it.effect("reads again chain reads or indexer reads, as asked", () =>
    Effect.gen(function*() {
      const chain = counted("test.chain", (options: { name: string }) => Effect.succeed(options.name))
      const indexer = counted("Indexer.test", (options: { name: string }) => Effect.succeed(options.name))
      const ens = client()
      const registry = AtomRegistry.make()
      const indexed = readAtom(ens, indexer.read, { name: "alice.eth" }, {})
      registry.mount(readAtom(ens, chain.read, { name: "alice.eth" }, {}))
      registry.mount(indexed)

      invalidate(registry, ens, { names: ["alice.eth"], addresses: [], chainId: mainnet.id, indexer: true })
      yield* AtomRegistry.getResult(registry, indexed, { suspendOnWaiting: true })

      assert.strictEqual(chain.calls.length, 1)
      assert.strictEqual(indexer.calls.length, 2)
    }))
})

// Reads also refresh for the names and accounts their values mention, not only their options.
describe("reads follow the subjects of their values", () => {
  it.effect("reads a primary name again when a write touches that name", () =>
    Effect.gen(function*() {
      const { read, calls } = counted("PrimaryName.get", (_: { address: string }) => Effect.succeed("alice.eth"))
      const ens = client()
      const registry = AtomRegistry.make()
      const atom = readAtom(ens, read, { address: alice }, {})
      registry.mount(atom)
      yield* AtomRegistry.getResult(registry, atom)

      invalidate(registry, ens, { names: ["alice.eth"], addresses: [], chainId: mainnet.id, indexer: false })
      yield* AtomRegistry.getResult(registry, atom, { suspendOnWaiting: true })

      assert.strictEqual(calls.length, 2)
    }))

  it.effect("reads an account's names again when one of them changes, whoever is named", () =>
    Effect.gen(function*() {
      const { read, calls } = counted(
        "Indexer.getNamesForAddress",
        (_: { address: string; cursor?: string | undefined }) =>
          Effect.succeed({ items: [{ name: "alice.eth" }], cursor: null, hasMore: false, totalCount: null })
      )
      const ens = client()
      const registry = AtomRegistry.make()
      const names = pagesAtom(ens, read, { address: alice })
      registry.mount(names)
      yield* AtomRegistry.getResult(registry, names)

      // An operator moved alice.eth away: the write named the name and the new owner only.
      invalidate(registry, ens, { names: ["alice.eth"], addresses: [bob], chainId: mainnet.id, indexer: true })
      yield* AtomRegistry.getResult(registry, names, { suspendOnWaiting: true })

      assert.strictEqual(calls.length, 2)
    }))
})
