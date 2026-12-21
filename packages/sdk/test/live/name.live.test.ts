import { assert, layer } from "@effect/vitest"
import { Deployments } from "@ensforge/contracts"
import { Name, Write } from "@ensforge/sdk/effect"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Stream from "effect/Stream"
import { keccak256, stringToHex } from "viem"

import { accountOf } from "./accounts.test-utils.ts"
import { label, liveClient, register } from "./live.test-utils.ts"

const signer = accountOf("name")
const second = accountOf("name", "second")
const own = label("name", "own")
const name = `${own}.eth`

layer(liveClient("name"), { excludeTestServices: true })("Name on Sepolia", (it) => {
  it.effect("reads a fresh ENSv2 name's owner, resolver, expiry and protocol", () =>
    Effect.gen(function*() {
      yield* register("name", { names: name })

      const state = yield* Name.get({ name })
      const location = yield* Name.getLocation({ name })

      assert.deepInclude(state, {
        name,
        kind: "v2-native",
        protocol: "v2",
        status: "registered",
        owner: signer.address,
        registry: Deployments.sepolia.v2.contracts.ethRegistry,
        wrapped: false
      })
      assert.isNotNull(state.resolver)
      assert.isTrue(state.expiry !== null && state.expiry > BigInt(Math.floor(Date.now() / 1000)))
      assert.isNull(location)
    }))

  it.effect("reads labels back from the live label store, and encodes a label it does not know", () =>
    Effect.gen(function*() {
      const unknown = keccak256(stringToHex(`ensforge-live-unknown-${own}`))

      const known = yield* Name.getLabel({ labelhash: Name.labelhashUnsafe(own) })
      const missing = yield* Name.getLabel({ labelhash: unknown })

      assert.strictEqual(known, own)
      assert.isNull(missing)
      assert.strictEqual(Name.fromLabelhash(unknown), `[${unknown.slice(2)}]`)
    }))

  it.effect("reads an ENSv1 name and the L2 location of a Basenames name", () =>
    Effect.gen(function*() {
      // A long-lived ENSv1 name ENS's team registered on Sepolia before ENSv2, unwrapped, expiring in 2034.
      const v1 = yield* Name.get({ name: "jefflau.eth" })
      const v1Location = yield* Name.getLocation({ name: "jefflau.eth" })
      const basename = yield* Name.getLocation({ name: "ensforge.basetest.eth" })

      assert.deepInclude(v1, { protocol: "v1", kind: "v1-unwrapped" })
      assert.isNull(v1Location)
      assert.deepInclude(basename, { kind: "l2", id: "basenames", chainId: 84532, parent: "basetest.eth" })
    }))

  it.effect("refuses the ENSv1-only manager, TTL and reclaim writes for an ENSv2 name before sending", () =>
    Effect.gen(function*() {
      const refusals = yield* Effect.all([
        Effect.flip(Write.prepare(Name.setManager({ name, manager: second.address }))),
        Effect.flip(Write.prepare(Name.setTtl({ name, ttl: 3600n }))),
        Effect.flip(Write.prepare(Name.reclaim({ name })))
      ])

      assert.deepStrictEqual(refusals.map((error) => [error._tag, error.reason._tag]), [
        ["NameError", "UnsupportedProtocol"],
        ["NameError", "UnsupportedProtocol"],
        ["NameError", "UnsupportedProtocol"]
      ])
    }))

  it.effect("transfers the name to the second account, which a watcher sees", () =>
    Effect.gen(function*() {
      const started = yield* Deferred.make<void>()
      const watcher = yield* Name.watch({ name }).pipe(
        Stream.tap(() => Deferred.succeed(started, undefined)),
        Stream.filter((change) => change.changed.includes("owner")),
        Stream.runHead,
        Effect.forkChild
      )
      yield* Deferred.await(started)

      const { receipts } = yield* Write.send(Name.transfer({ name, to: second.address }))
      const change = yield* Fiber.join(watcher)
      const state = yield* Name.get({ name })

      assert.strictEqual(state.owner, second.address)
      assert.strictEqual(change._tag, "Some")
      if (change._tag === "Some") {
        assert.strictEqual(change.value.state.owner, second.address)
        assert.strictEqual(change.value.blockNumber, receipts.at(-1)?.blockNumber)
      }
    }))

  it.effect("transfers the name back, signed by the second account", () =>
    Effect.gen(function*() {
      yield* Write.send(Name.transfer({ name, to: signer.address })).pipe(
        Effect.provide(liveClient("name", { role: "second" }))
      )

      const state = yield* Name.get({ name })

      assert.strictEqual(state.owner, signer.address)
    }))
})
