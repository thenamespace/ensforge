import { assert, layer } from "@effect/vitest"
import { Indexer, Name, Registry, Subname, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"

import { accountOf } from "./accounts.test-utils.ts"
import { label, liveClient, register } from "./live.test-utils.ts"

const signer = accountOf("registry")
const parent = `${label("registry", "parent")}.eth`
const child = `child.${parent}`

// The tests build on each other: the first registers the name and attaches a fresh registry to it.
layer(liveClient("registry"), { excludeTestServices: true })("Registry on Sepolia", (it) => {
  it.effect("deploys a UserRegistry as a fresh name's subregistry, on the latest build", () =>
    Effect.gen(function*() {
      yield* register("registry", { names: parent })

      const { value } = yield* Write.send(Registry.deploy({ attachTo: parent }))
      const info = yield* Registry.get({ name: parent, account: signer.address, strict: true })

      assert.strictEqual(info.address, value.registry)
      assert.strictEqual(info.kind, "user")
      assert.strictEqual(info.canonicalName, parent)
      assert.strictEqual(info.build, "latest")
      assert.deepStrictEqual(info.upgrade, { latest: info.implementation, eligible: false, blocker: "up-to-date" })
    }))

  it.effect("sets the registry's metadata URI", () =>
    Effect.gen(function*() {
      yield* Write.send(Registry.setUri({ name: parent, uri: "https://registry.example/{id}.json" }))
      const info = yield* Registry.get({ name: parent, strict: true })

      assert.strictEqual(info.uri, "https://registry.example/{id}.json")
    }))

  it.effect("refuses an upgrade to the implementation the registry already runs, before sending", () =>
    Effect.gen(function*() {
      const refused = yield* Effect.flip(Write.prepare(Registry.upgrade({ name: parent })))

      assert.deepStrictEqual([refused._tag, refused.reason._tag], ["InputError", "InvalidArgument"])
    }))

  it.effect("replaces the name's registry with a new one that keeps its subnames", () =>
    Effect.gen(function*() {
      const before = yield* Registry.get({ name: parent, strict: true })
      const { receipts } = yield* Write.send(Subname.create({ name: child, resolver: null }))
      // `replace` copies the subnames the indexer lists, so it has to have seen the subname first.
      yield* Indexer.waitForBlock({ blockNumber: receipts[receipts.length - 1]!.blockNumber })

      const { value } = yield* Write.send(Registry.replace({ name: parent }))
      const after = yield* Registry.get({ name: parent, strict: true })
      const copied = yield* Name.get({ name: child })

      assert.notStrictEqual(value.registry, before.address)
      assert.strictEqual(after.address, value.registry)
      assert.strictEqual(copied.registry, value.registry)
      assert.strictEqual(copied.owner, signer.address)
    }))

  it.effect("refuses to attach a registry to a name the signer does not hold, before sending", () =>
    Effect.gen(function*() {
      const { address } = yield* Registry.get({ name: parent, strict: true })

      // `questbot.eth`: an ENSv2 name migrated on Sepolia by someone else (bigname `migration` event, 2026-12-21).
      const refused = yield* Effect.flip(
        Write.prepare(Registry.attach({ name: "questbot.eth", registry: address, replace: true }))
      )

      assert.deepStrictEqual([refused._tag, refused.reason._tag], ["AuthorizationError", "MissingRoles"])
    }))
})
