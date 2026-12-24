import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Write } from "@ensforge/sdk/effect"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import { encodeFunctionData, type Hex, http, multicall3Abi, namehash } from "viem"

import { speedingUp, throughWallet } from "./resume.test-utils.ts"

// A hash no transaction has: what a dropped or replaced transaction leaves behind.
const vanished: Hex = `0x${"ab".repeat(32)}`

DevnetTest.layer(Mainnet, { isolate: true })("Write.resume on the Mainnet devnet", (it) => {
  it.effect("confirms a step the wallet sped up instead of sending it again", () =>
    Effect.gen(function*() {
      const { l1, layer, setName, nonce, speedUp } = yield* speedingUp()
      // The second step reverts, since alice does not own `eth`: the send stops after the first step, and so does the
      // resume.
      const takeEth = {
        to: l1.ensV1.registry.address,
        data: encodeFunctionData({
          abi: Abis.v1.ensRegistry,
          functionName: "setOwner",
          args: [namehash("eth"), Accounts.alice.address]
        })
      }
      const writes = [
        Write.fromCalls({ operation: "Test.setName", calls: [setName("a.eth"), setName("b.eth")] }),
        Write.fromCalls({ operation: "Test.takeEth", calls: [takeEth] })
      ] as const
      const before = yield* nonce()

      // The step's first call is sped up while it waits for the second, and the second while the plan waits for it.
      const { failed, speedUps } = yield* Effect.gen(function*() {
        yield* l1.use((client) => client.setAutomine(false))
        const fiber = yield* Effect.forkChild(
          Effect.flip(Write.send(writes, { simulate: false }).pipe(Effect.provide(layer)))
        )
        const speedUps = [yield* speedUp, yield* speedUp]

        return { failed: yield* Fiber.join(fiber), speedUps }
      }).pipe(Effect.ensuring(Effect.ignore(l1.use((client) => client.setAutomine(true)))))
      const id = failed.planId ?? ""
      const events: Array<string> = []
      yield* Effect.flip(
        Write.resume({ id }, { onStep: (event) => events.push(`${event.step.id}:${event.status}`) }).pipe(
          Effect.provide(layer)
        )
      )
      const progress = yield* Write.getProgress({ id }).pipe(Effect.provide(layer))
      const after = yield* nonce()

      assert.deepStrictEqual(progress.submitted["0.calls"], speedUps)
      assert.deepStrictEqual(events, ["0.calls:confirmed", "1.calls:failed"])
      assert.strictEqual(after, before + 2)
    }), { meta: { cases: ["A11"] } })

  it.effect(
    "sends the calls of a step that were not sent before it stopped, and only those",
    () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const storage = Plan.memoryStorage()
        // Without atomic bundles the step's two calls go one transaction at a time: the first wallet approves one.
        const layerOf = (rejectAfter: number | undefined) =>
          Ensforge.layer({
            chain: l1.chain,
            transports: { [l1.chainId]: http(l1.rpcUrl) },
            deployment: DevnetClient.deployment(l1),
            wallet: l1.wallet(Accounts.alice, { atomic: false, rejectAfter }).client,
            storage,
            publicRpc: false
          })
        const setName = (name: string) => ({
          to: l1.ensV1.reverseRegistrar.address,
          data: encodeFunctionData({ abi: Abis.v1.reverseRegistrar, functionName: "setName", args: [name] })
        })
        const write = Write.fromCalls({
          operation: "Test.setName",
          calls: [setName("first.eth"), setName("second.eth")]
        })
        const nonce = () => l1.use((client) => client.getTransactionCount({ address: Accounts.alice.address }))
        const before = yield* nonce()

        const stopped = yield* Effect.flip(Write.send(write, { simulate: false }).pipe(Effect.provide(layerOf(1))))
        const events: Array<string> = []
        const resumed = yield* Write.resume({ id: stopped.planId ?? "" }, {
          onStep: (event) => events.push(`${event.step.id}:${event.status}`)
        }).pipe(Effect.provide(layerOf(undefined)))
        const name = yield* l1.use((client) =>
          client.readContract({
            address: l1.ensV1.publicResolver.address,
            abi: Abis.v1.publicResolver,
            functionName: "name",
            args: [namehash(`${Accounts.alice.address.slice(2).toLowerCase()}.addr.reverse`)]
          })
        )

        assert.strictEqual(yield* nonce(), before + 2)
        assert.strictEqual(resumed.hashes.length, 2)
        assert.strictEqual(name, "second.eth")
        assert.deepStrictEqual(events, ["calls:submitted", "calls:confirmed"])
      }),
    { meta: { cases: ["A16"] } }
  )

  it.effect("keeps a sped-up call when the wallet rejects the step's next one", () =>
    Effect.gen(function*() {
      let sends = 0
      const { l1, layer, setName, nonce, speedUp } = yield* speedingUp((method) => {
        if (method !== "eth_sendRawTransaction" || ++sends !== 2) return
        throw Object.assign(new Error("User rejected the request."), { code: 4001 })
      })
      const write = Write.fromCalls({ calls: [setName("a.eth"), setName("b.eth")] })
      const before = yield* nonce()

      const { failed, hash } = yield* Effect.gen(function*() {
        yield* l1.use((client) => client.setAutomine(false))
        const fiber = yield* Effect.forkChild(
          Effect.flip(Write.send(write, { simulate: false }).pipe(Effect.provide(layer)))
        )
        const hash = yield* speedUp

        return { failed: yield* Fiber.join(fiber), hash }
      }).pipe(Effect.ensuring(Effect.ignore(l1.use((client) => client.setAutomine(true)))))
      const resumed = yield* Write.resume({ id: failed.planId ?? "" }).pipe(Effect.provide(layer))

      assert.strictEqual(failed.reason._tag, "UserRejected")
      assert.strictEqual(resumed.hashes[0], hash)
      assert.strictEqual(yield* nonce(), before + 2)
    }))

  it.effect("fails, and sends nothing, while the RPC cannot say whether the transaction landed", () =>
    Effect.gen(function*() {
      let down = false
      const { layer, setName, nonce } = yield* throughWallet({
        beforeRpc: (method) => {
          if (down && method === "eth_getTransactionByHash") {
            throw Object.assign(new Error("rate limited"), { code: -32005 })
          }
        }
      })
      const before = yield* nonce()

      const { failed, resumed, sent } = yield* Effect.gen(function*() {
        const sent = yield* Write.send(Write.fromCalls({ calls: [setName("a.eth")] }))
        down = true
        const failed = yield* Effect.flip(Write.resume({ id: sent.plan.id }))
        down = false

        return { failed, resumed: yield* Write.resume({ id: sent.plan.id }), sent }
      }).pipe(Effect.provide(layer))

      assert.strictEqual(failed.reason._tag, "RateLimited")
      assert.deepStrictEqual(resumed.hashes, sent.hashes)
      assert.strictEqual(yield* nonce(), before + 1)
    }))

  it.effect("follows a bundle again after the wallet fails to report its status", () =>
    Effect.gen(function*() {
      let reads = 0
      const { layer, setName, wallet } = yield* throughWallet({
        atomic: true,
        beforeWallet: (method) => {
          if (method === "wallet_getCallsStatus" && ++reads === 1) throw new Error("fetch failed")
        }
      })

      const result = yield* Write.send(Write.fromCalls({ calls: [setName("a.eth"), setName("b.eth")] })).pipe(
        Effect.provide(layer)
      )

      assert.strictEqual(result.receipts.at(-1)?.status, "success")
      assert.strictEqual(wallet.requests.filter((method) => method === "wallet_sendCalls").length, 1)
    }))

  it.effect("sends only the calls whose transactions vanished", () =>
    Effect.gen(function*() {
      const { layer, setName, nonce, storage } = yield* throughWallet()
      const before = yield* nonce()

      const { resumed, sent } = yield* Effect.gen(function*() {
        const sent = yield* Write.send(Write.fromCalls({ calls: [setName("a.eth"), setName("b.eth")] }))
        const progress = yield* Write.getProgress({ id: sent.plan.id })
        yield* Effect.promise(() => storage.set({ ...progress, submitted: { calls: [sent.hashes[0]!, vanished] } }))

        return { resumed: yield* Write.resume({ id: sent.plan.id }), sent }
      }).pipe(Effect.provide(layer))

      assert.strictEqual(resumed.hashes[0], sent.hashes[0])
      assert.strictEqual(yield* nonce(), before + 3)
    }))

  it.effect("sends none of the calls that reconciled transactions made", () =>
    Effect.gen(function*() {
      const { l1, layer, setName, nonce, storage } = yield* throughWallet()
      const first = setName("a.eth")
      const second = setName("b.eth")
      const plan = yield* Write.prepare(Write.fromCalls({ calls: [first, second] })).pipe(Effect.provide(layer))
      const own = yield* l1.send({ account: Accounts.alice, ...first })
      const lost = yield* l1.send({ account: Accounts.alice, ...second })
      const batch = yield* l1.send({
        account: Accounts.alice,
        to: l1.chain.contracts!.multicall3!.address,
        data: encodeFunctionData({
          abi: multicall3Abi,
          functionName: "aggregate3",
          args: [[first, second].map(({ to, data }) => ({ target: to, allowFailure: false, callData: data }))]
        })
      })
      const before = yield* nonce()
      const reconciled = Effect.fnUntraced(function*(submitted: ReadonlyArray<Hex>, hash: Hex) {
        yield* Effect.promise(() =>
          storage.set({
            plan,
            status: "failed",
            submitted: { calls: submitted },
            bundles: {},
            references: {},
            updatedAt: 0
          })
        )
        const progress = yield* Write.reconcile({ id: plan.id, step: "calls", hash })
        yield* Write.resume({ id: plan.id })

        return progress.submitted["calls"]
      })

      const submitted = yield* Effect.all({
        next: reconciled([own.hash], lost.hash),
        replaced: reconciled([vanished, lost.hash], own.hash),
        batched: reconciled([], batch.hash)
      }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(submitted, {
        next: [own.hash, lost.hash],
        replaced: [own.hash, lost.hash],
        batched: [batch.hash, batch.hash]
      })
      assert.strictEqual(yield* nonce(), before)
    }))

  it.effect("confirms a transaction the user approved after the send was interrupted", () =>
    Effect.gen(function*() {
      const prompted = yield* Deferred.make<void>()
      const approved = yield* Deferred.make<void>()
      const saved = yield* Deferred.make<string>()
      const memory = Plan.memoryStorage()
      const { layer, setName, nonce } = yield* throughWallet({
        storage: {
          ...memory,
          set: (progress) =>
            memory.set(progress).then(() => {
              if (progress.submitted["calls"] !== undefined) Deferred.doneUnsafe(saved, Exit.succeed(progress.plan.id))
            })
        },
        beforeWallet: (method) => {
          if (method !== "eth_sendTransaction") return
          Deferred.doneUnsafe(prompted, Exit.void)

          return Effect.runPromise(Deferred.await(approved))
        }
      })
      const before = yield* nonce()
      const events: Array<string> = []

      const fiber = yield* Effect.forkChild(
        Write.send(Write.fromCalls({ calls: [setName("a.eth")] }), { onStep: ({ status }) => events.push(status) })
          .pipe(
            Effect.provide(layer)
          )
      )
      yield* Deferred.await(prompted)
      yield* Fiber.interrupt(fiber)
      yield* Deferred.succeed(approved, undefined)
      const id = yield* Deferred.await(saved)
      yield* Write.resume({ id }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(events, [])
      assert.strictEqual(yield* nonce(), before + 1)
    }))

  it.effect("continues from the storage's progress when the given one is older", () =>
    Effect.gen(function*() {
      const { layer, setName, nonce } = yield* throughWallet()
      const before = yield* nonce()

      yield* Effect.gen(function*() {
        const plan = yield* Write.prepare(Write.fromCalls({ calls: [setName("a.eth")] }))
        const unsent = { plan, status: "pending", submitted: {}, bundles: {}, references: {}, updatedAt: 0 } as const
        yield* Write.resume(unsent)
        yield* Write.resume(unsent)
      }).pipe(Effect.provide(layer))

      assert.strictEqual(yield* nonce(), before + 1)
    }))
})
