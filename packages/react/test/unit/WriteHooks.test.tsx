import { assert, describe, it } from "@effect/vitest"
import { EnsforgeProvider, Read, useRead } from "@ensforge/react"
import { useWriteAtom } from "@ensforge/react/internal/useWriteAtom"
import { make, type Sender } from "@ensforge/react/internal/writeAtom"
import { Ensforge, Plan, type Write } from "@ensforge/sdk"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import type * as React from "react"
import { base, mainnet } from "viem/chains"

import { renderHook } from "../hook.test-utils.tsx"
import { actUntil } from "../render.test-utils.ts"

const signer = "0x0000000000000000000000000000000000000b0b"

const provided = (ens: Ensforge.Ensforge) => (children: React.ReactNode) => (
  <EnsforgeProvider client={ens}>{children}</EnsforgeProvider>
)

const planOf = (fields: Partial<Plan.Plan>): Plan.Plan => ({
  id: "plan-1",
  operation: "Test.write",
  chainId: mainnet.id,
  account: signer,
  steps: [],
  calls: [],
  requirements: [],
  warnings: [],
  deploys: [],
  ...fields
})

const step: Plan.Step = { id: "records", description: "Set records", calls: [] }

const resultOf = (plan: Plan.Plan): Write.Write.Result<string> => ({
  value: plan.operation,
  plan,
  hash: "0x",
  hashes: [],
  receipts: []
})

// A send of the test's own through the write hooks' seam: each input answers when the test completes its deferred,
// after reporting the events the input lists.
const scripted = () => {
  const answers = new Map<string, Deferred.Deferred<Write.Write.Result<string>, string>>()
  const answerOf = (name: string) => {
    const existing = answers.get(name)
    if (existing !== undefined) return existing

    const created = Deferred.makeUnsafe<Write.Write.Result<string>, string>()
    answers.set(name, created)

    return created
  }
  const sender: Sender<
    { readonly name: string; readonly events?: ReadonlyArray<Write.Write.Event["status"]> },
    Write.Write.Result<string>,
    string
  > = {
    run: (input, options) =>
      Effect.suspend(() => {
        for (const status of input.events ?? []) options.onStep?.({ planId: "plan-1", step, status })

        return Deferred.await(answerOf(input.name))
      }),
    sent: (result) => result
  }
  const succeed = (name: string, plan = planOf({ operation: name })) => Deferred.succeed(answerOf(name), resultOf(plan))
  const fail = (name: string, error: string) => Deferred.fail(answerOf(name), error)

  return { sender, succeed, fail }
}

// Starts a `sendAsync` at once, in a fiber that settles with it, so a test can start several before any settles.
const sending = (sendAsync: () => Promise<Write.Write.Result<string>>) =>
  Effect.forkDetach(Effect.tryPromise({ try: sendAsync, catch: (error) => error }), { startImmediately: true })

// A read of the test's own that counts its calls, so a test sees which reads a write refreshed.
const counted = (key: string) => {
  const calls: Array<string> = []
  const read = Read.make({
    key,
    run: (options: { readonly name: string }) => Effect.sync(() => calls.push(options.name))
  })

  return { read, calls }
}

describe("useWrite", () => {
  it.effect("tracks status, steps and data, passes events to the caller's onStep, and resets", () =>
    Effect.gen(function*() {
      const { sender, succeed } = scripted()
      const hook = yield* renderHook(
        () => useWriteAtom(undefined, sender),
        undefined,
        provided(Ensforge.make({ chain: mainnet }))
      )
      const own: Array<string> = []

      yield* actUntil(Effect.sync(() =>
        hook.current().send({ name: "alice.eth", events: ["submitted", "confirmed"] }, {
          onStep: (event) => own.push(event.status)
        })
      ))
      const pending = yield* hook.until((result) => result.isPending)
      yield* succeed("alice.eth")
      const done = yield* hook.until((result) => result.status === "success")
      yield* actUntil(Effect.sync(() => hook.current().reset()))
      const reset = yield* hook.until((result) => result.status === "idle")

      assert.strictEqual(pending.status, "pending")
      assert.deepStrictEqual(pending.steps.map((event) => event.status), ["submitted", "confirmed"])
      assert.deepStrictEqual(own, ["submitted", "confirmed"])
      assert.strictEqual(done.data?.value, "alice.eth")
      assert.isUndefined(reset.data)
      assert.deepStrictEqual(reset.steps, [])
    }))

  it.effect("rejects sendAsync with the send's error, which status and error show", () =>
    Effect.gen(function*() {
      const { sender, fail } = scripted()
      const hook = yield* renderHook(
        () => useWriteAtom(undefined, sender),
        undefined,
        provided(Ensforge.make({ chain: mainnet }))
      )

      const sent = yield* actUntil(sending(() => hook.current().sendAsync({ name: "fail.eth" })))
      yield* fail("fail.eth", "rejected")
      const rejected = yield* Effect.flip(Fiber.join(sent))
      const result = yield* hook.until((result) => result.status === "error")

      assert.strictEqual(rejected, "rejected")
      assert.strictEqual(result.error, "rejected")
    }))

  // Regression: overlapping sends resolved with another send's result.
  it.effect("settles each sendAsync with its own send, and shows the latest one started", () =>
    Effect.gen(function*() {
      const { sender, succeed } = scripted()
      const hook = yield* renderHook(
        () => useWriteAtom(undefined, sender),
        undefined,
        provided(Ensforge.make({ chain: mainnet }))
      )

      const first = yield* actUntil(sending(() => hook.current().sendAsync({ name: "first.eth" })))
      const second = yield* actUntil(sending(() => hook.current().sendAsync({ name: "second.eth" })))
      yield* succeed("second.eth")
      const latest = yield* hook.until((result) => result.status === "success")
      yield* succeed("first.eth")
      const firstValue = yield* Fiber.join(first)
      const secondValue = yield* Fiber.join(second)
      const after = hook.current()

      assert.strictEqual(firstValue.value, "first.eth")
      assert.strictEqual(secondValue.value, "second.eth")
      assert.strictEqual(latest.data?.value, "second.eth")
      assert.strictEqual(after.data?.value, "second.eth")
    }))

  it.effect("clears the state on reset while a send is pending, and the send still settles", () =>
    Effect.gen(function*() {
      const { sender, succeed } = scripted()
      const hook = yield* renderHook(
        () => useWriteAtom(undefined, sender),
        undefined,
        provided(Ensforge.make({ chain: mainnet }))
      )

      const pending = yield* actUntil(sending(() => hook.current().sendAsync({ name: "alice.eth" })))
      yield* hook.until((result) => result.isPending)
      yield* actUntil(Effect.sync(() => hook.current().reset()))
      const reset = yield* hook.until((result) => result.status === "idle")
      yield* succeed("alice.eth")
      const settled = yield* Fiber.join(pending)

      assert.isFalse(reset.isPending)
      assert.strictEqual(settled.value, "alice.eth")
      assert.strictEqual(hook.current().status, "idle")
    }))

  it.effect("drops the previous data when a later send fails", () =>
    Effect.gen(function*() {
      const { sender, fail, succeed } = scripted()
      const hook = yield* renderHook(
        () => useWriteAtom(undefined, sender),
        undefined,
        provided(Ensforge.make({ chain: mainnet }))
      )

      yield* actUntil(Effect.sync(() => hook.current().send({ name: "alice.eth" })))
      yield* succeed("alice.eth")
      yield* hook.until((result) => result.status === "success")
      yield* actUntil(Effect.sync(() => hook.current().send({ name: "bob.eth" })))
      yield* fail("bob.eth", "rejected")
      const failed = yield* hook.until((result) => result.status === "error")

      assert.isUndefined(failed.data)
    }))

  it.effect("keeps showing a send in flight when the client changes", () =>
    Effect.gen(function*() {
      const { sender, succeed } = scripted()
      const hook = yield* renderHook(
        (client: Ensforge.Ensforge) => useWriteAtom(client, sender),
        Ensforge.make({ chain: mainnet }),
        (children) => children
      )
      yield* actUntil(Effect.sync(() => hook.current().send({ name: "alice.eth", events: ["submitted"] })))
      yield* hook.until((result) => result.isPending)

      yield* hook.rerender(Ensforge.make({ chain: mainnet }))
      const swapped = hook.current()
      yield* succeed("alice.eth")
      const done = yield* hook.until((result) => !result.isPending)

      assert.isTrue(swapped.isPending)
      assert.strictEqual(swapped.steps.length, 1)
      assert.strictEqual(done.data?.value, "alice.eth")
    }))

  // `EnsforgeProvider` disposes its registry once it unmounted, while a send may still run.
  it.effect("finishes a send whose registry was disposed", () =>
    Effect.gen(function*() {
      const mined = yield* Deferred.make<void>()
      const own: Array<string> = []
      const sender: Sender<string, string, never> = {
        run: Effect.fnUntraced(function*(name, options) {
          options.onStep?.({ planId: "plan-1", step, status: "submitted" })
          yield* Deferred.await(mined)
          options.onStep?.({ planId: "plan-1", step, status: "confirmed" })

          return name
        }),
        sent: () => resultOf(planOf({ touches: { names: ["alice.eth"], addresses: [] } }))
      }
      const registry = AtomRegistry.make()
      const write = make(Ensforge.make({ chain: mainnet }), sender)
      registry.mount(write.result)
      const sent = yield* Effect.forkChild(
        write.send("alice.eth", { onStep: (event) => own.push(event.status) }).pipe(
          Effect.provideService(AtomRegistry.AtomRegistry, registry)
        ),
        { startImmediately: true }
      )

      registry.dispose()
      yield* Deferred.succeed(mined, undefined)

      assert.strictEqual(yield* Fiber.join(sent), "alice.eth")
      assert.deepStrictEqual(own, ["submitted", "confirmed"])
    }))

  it.effect("gives each component its own state", () =>
    Effect.gen(function*() {
      const { sender, succeed } = scripted()
      const ens = Ensforge.make({ chain: mainnet })
      const first = yield* renderHook(() => useWriteAtom(undefined, sender), undefined, provided(ens))
      const second = yield* renderHook(() => useWriteAtom(undefined, sender), undefined, provided(ens))

      yield* actUntil(Effect.sync(() => first.current().send({ name: "alice.eth" })))
      yield* succeed("alice.eth")
      yield* first.until((result) => result.status === "success")

      assert.strictEqual(second.current().status, "idle")
    }))
})

describe("refresh after a write", () => {
  it.effect("reads the touched names and their parents again once the send succeeds, and no others", () =>
    Effect.gen(function*() {
      const { sender, succeed } = scripted()
      const { read, calls } = counted("test.chainRead")
      const indexed = counted("Indexer.test")
      const hook = yield* renderHook(
        () => ({
          write: useWriteAtom(undefined, sender),
          reads: [
            useRead(read, { name: "pay.alice.eth" }),
            useRead(read, { name: "alice.eth" }),
            useRead(read, { name: "bob.eth" }),
            useRead(indexed.read, { name: "pay.alice.eth" })
          ]
        }),
        undefined,
        provided(Ensforge.make({ chain: mainnet }))
      )
      yield* hook.until(({ reads }) => reads.every((result) => result.status === "success"))

      yield* actUntil(Effect.sync(() => hook.current().write.send({ name: "write" })))
      yield* succeed("write", planOf({ touches: { names: ["pay.alice.eth"], addresses: [] } }))
      yield* hook.until(() => calls.length === 5)

      assert.deepStrictEqual(calls, ["pay.alice.eth", "alice.eth", "bob.eth", "pay.alice.eth", "alice.eth"])
      assert.deepStrictEqual(indexed.calls, ["pay.alice.eth"])
    }))

  // Regression: a send that failed after a confirmed step left its reads stale.
  it.effect("reads the touched names again when the send fails after one of its steps was confirmed", () =>
    Effect.gen(function*() {
      const storage = Plan.memoryStorage()
      const plan = planOf({ touches: { names: ["alice.eth"], addresses: [] } })
      yield* Effect.promise(() =>
        storage.set({ plan, status: "failed", submitted: {}, bundles: {}, references: {}, updatedAt: 0 })
      )
      const { sender, fail } = scripted()
      const { read, calls } = counted("test.failedWrite")
      const hook = yield* renderHook(
        () => ({ write: useWriteAtom(undefined, sender), read: useRead(read, { name: "alice.eth" }) }),
        undefined,
        provided(Ensforge.make({ chain: mainnet, storage }))
      )
      yield* hook.until(({ read }) => read.status === "success")

      yield* actUntil(Effect.sync(() => hook.current().write.send({ name: "write", events: ["confirmed"] })))
      yield* fail("write", "rejected")
      yield* hook.until(() => calls.length === 2)

      assert.deepStrictEqual(calls, ["alice.eth", "alice.eth"])
    }))

  // Regression: an L2 write refreshed reads keyed by the L2, which the client's reads are not.
  it.effect("reads a name of an L2 again through the client's chain once its write lands on the L2", () =>
    Effect.gen(function*() {
      const { sender, succeed } = scripted()
      const { read, calls } = counted("test.l2Read")
      const hook = yield* renderHook(
        () => ({ write: useWriteAtom(undefined, sender), read: useRead(read, { name: "alice.base.eth" }) }),
        undefined,
        provided(Ensforge.make({ chain: mainnet }))
      )
      yield* hook.until(({ read }) => read.status === "success")

      yield* actUntil(Effect.sync(() => hook.current().write.send({ name: "write" })))
      yield* succeed("write", planOf({ chainId: base.id, touches: { names: ["alice.base.eth"], addresses: [] } }))
      yield* hook.until(() => calls.length === 2)

      assert.deepStrictEqual(calls, ["alice.base.eth", "alice.base.eth"])
    }))
})
