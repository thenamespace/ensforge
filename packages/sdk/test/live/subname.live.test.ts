import { assert, layer } from "@effect/vitest"
import { Indexer, Name, Records, Subname, Write } from "@ensforge/sdk/effect"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Str from "effect/String"

import { accountOf } from "./accounts.test-utils.ts"
import { label, liveClient, register } from "./live.test-utils.ts"

const signer = accountOf("subname")
const second = accountOf("subname", "second")
const parent = `${label("subname", "parent")}.eth`
const own = `own.${parent}`
const given = `given.${parent}`

// The tests build on each other: the first registers the parent and creates its subnames.
layer(liveClient("subname"), { excludeTestServices: true })("Subname on Sepolia", (it) => {
  it.effect("creates subnames under a fresh ENSv2 name, for the signer with records and for another owner", () =>
    Effect.gen(function*() {
      yield* register("subname", { names: parent })

      const { plan } = yield* Write.send(
        Subname.create({ name: own, records: { texts: { url: "https://own.example" } } })
      )
      yield* Write.send(Subname.create({ name: given, owner: second.address, resolver: null }))
      const ownState = yield* Name.get({ name: own })
      const givenState = yield* Name.get({ name: given })
      const url = yield* Records.getText({ name: own, key: "url" })

      // The parent has no subregistry yet, so the first create deploys one, and a resolver for the subname.
      assert.deepStrictEqual(Arr.sort(plan.deploys.map((deploy) => deploy.contract), Str.Order), [
        "registry",
        "resolver"
      ])
      assert.strictEqual(ownState.owner, signer.address)
      assert.strictEqual(givenState.owner, second.address)
      assert.isNull(givenState.resolver)
      assert.strictEqual(url, "https://own.example")
    }))

  it.effect("lists the new subnames on the public indexer once it reaches the write's block", () =>
    Effect.gen(function*() {
      const { receipts } = yield* Write.send(Records.set({ name: own, texts: { description: "indexed" } }))

      yield* Indexer.waitForBlock({ blockNumber: receipts[receipts.length - 1]!.blockNumber })
      const page = yield* Indexer.getSubnames({ name: parent, limit: 50 })

      assert.deepStrictEqual(Arr.sort(Arr.map(page.items, (item) => item.name), Str.Order), [given, own])
    }))

  it.effect("updates a subname's records and moves its resolver", () =>
    Effect.gen(function*() {
      const before = yield* Name.get({ name: own })

      yield* Write.send(Records.set({ name: own, texts: { url: "https://updated.example" } }))
      const url = yield* Records.getText({ name: own, key: "url" })
      yield* Write.send(Subname.update({ name: given, resolver: before.resolver! }))
      const moved = yield* Name.get({ name: given })

      assert.strictEqual(url, "https://updated.example")
      assert.strictEqual(moved.resolver, before.resolver)
    }))

  it.effect("refuses a taken label, an invalid label and a parent the signer does not hold, before sending", () =>
    Effect.gen(function*() {
      const taken = yield* Effect.flip(Write.prepare(Subname.create({ name: own })))
      const invalid = yield* Effect.flip(Write.prepare(Subname.create({ name: `in valid.${parent}` })))
      // `questbot.eth`: an ENSv2 name migrated on Sepolia by someone else (bigname `migration` event, 2026-12-21).
      const foreign = yield* Effect.flip(Write.prepare(Subname.create({ name: `x.questbot.eth`, resolver: null })))

      assert.deepStrictEqual([taken._tag, taken.reason._tag], ["NameError", "NameNotAvailable"])
      assert.deepStrictEqual([invalid._tag, invalid.reason._tag], ["InputError", "InvalidName"])
      assert.strictEqual(foreign._tag, "AuthorizationError")
    }))

  it.effect("removes a subname held by another owner, as the parent's holder", () =>
    Effect.gen(function*() {
      const { receipts } = yield* Write.send(Subname.remove({ name: given }))
      const state = yield* Name.get({ name: given })

      yield* Indexer.waitForBlock({ blockNumber: receipts[receipts.length - 1]!.blockNumber })
      const page = yield* Indexer.getSubnames({ name: parent, limit: 50, includeExpired: false })

      assert.isTrue(state.available)
      assert.deepStrictEqual(Arr.map(page.items, (item) => item.name), [own])
    }))
})
