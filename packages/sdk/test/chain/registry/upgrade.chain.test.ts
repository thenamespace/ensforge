import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Registry, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, getAddress } from "viem"

import userRegistryImpl from "@ensforge/testing/artifacts/v2/UserRegistryImpl.json" with { type: "json" }
import { signerOn } from "../writes/writes.test-utils.ts"

// A UserRegistry implementation that accepts an upgrade from the deployment's current one, which no deployed
// implementation does.
const nextImplementation = Effect.fnUntraced(function*() {
  const { l1 } = yield* signerOn(Accounts.alice)
  const v2 = l1.ensV2

  return yield* l1.deploy({
    label: "test.nextUserRegistryImplementation",
    artifact: { abi: Abis.v2.userRegistry, bytecode: userRegistryImpl.bytecode as `0x${string}` },
    args: [
      v2.labelStore.address,
      v2.contractNamer.address,
      v2.registryUpgradeSet.address,
      [v2.userRegistryImplementation.address],
      v2.boxedEnsUriRenderer.address
    ]
  })
})

const upgradeCall = (registry: Address, implementation: Address, data: `0x${string}` = "0x") => ({
  to: registry,
  data: encodeFunctionData({
    abi: Abis.v2.userRegistry,
    functionName: "upgradeToAndCall",
    args: [implementation, data]
  })
})

DevnetTest.layer(Mainnet, { isolate: true })(
  "Registry.get, Registry.setUri and Registry.upgrade on the Mainnet devnet",
  (it) => {
    it.effect(
      "tells the kinds of registry apart",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(Accounts.alice)
          const { name: migrated } = yield* l1.fixtures.byId("migration.locked")
          const kindOf = (target: Registry.Target) =>
            Registry.get({ ...target, strict: true }).pipe(Effect.map((info) => info.kind), Effect.provide(layer))

          const kinds = yield* Effect.all([
            kindOf({ registry: l1.ensV2.rootRegistry.address }),
            kindOf({ registry: l1.ensV2.ethRegistry.address }),
            kindOf({ name: migrated }),
            kindOf({ registry: Accounts.bob.address })
          ])
          const none = yield* Registry.get({ name: "nick.eth" }).pipe(Effect.provide(layer))
          const strict = yield* Effect.flip(Registry.get({ name: "nick.eth", strict: true })).pipe(
            Effect.provide(layer)
          )

          assert.deepStrictEqual(kinds, ["root", "eth", "wrapper", "unknown"])
          assert.isNull(none)
          assert.strictEqual(strict.reason._tag, "RegistryNotFound")
        }),
      { meta: { cases: ["M:A22"] } }
    )

    it.effect(
      "keeps a registry on an older implementation, which the latest one does not accept (KL-23)",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(Accounts.alice)
          const old = yield* l1.fixtures.byId("v2.registry.previous-implementation")

          const info = yield* Registry.get({ name: old.name, account: Accounts.alice.address, strict: true })
            .pipe(Effect.provide(layer))
          const refused = yield* Effect.flip(Write.prepare(Registry.upgrade({ name: old.name })))
            .pipe(Effect.provide(layer))

          assert.strictEqual(info.kind, "user")
          assert.strictEqual(info.implementation, getAddress(String(old.facts["implementation"])))
          assert.strictEqual(info.build, "earlier")
          assert.deepStrictEqual(info.upgrade, {
            latest: getAddress(l1.ensV2.userRegistryImplementation.address),
            eligible: false,
            blocker: "not-approved"
          })
          assert.strictEqual(refused._tag, "InputError")
          assert.strictEqual(refused.reason._tag, "UpgradeNotApproved")
        }),
      { meta: { cases: ["M:A26"] } }
    )

    it.effect(
      "upgrades a registry to an implementation that accepts its current one",
      () =>
        Effect.gen(function*() {
          const { layer } = yield* signerOn(Accounts.alice)
          const bob = yield* signerOn(Accounts.bob)
          const next = yield* nextImplementation()
          const { value } = yield* Write.send(Registry.deploy()).pipe(Effect.provide(layer))
          const registry = value.registry

          const deployed = yield* Registry.get({ registry, strict: true }).pipe(Effect.provide(layer))
          const current = yield* Effect.flip(Write.prepare(Registry.upgrade({ registry }))).pipe(Effect.provide(layer))
          const unauthorized = yield* Effect.flip(
            Write.prepare(Registry.upgrade({ registry, implementation: next.address }))
          ).pipe(Effect.provide(bob.layer))
          const plan = yield* Write.prepare(Registry.upgrade({ registry, implementation: next.address }))
            .pipe(Effect.provide(layer))
          yield* Write.send(plan).pipe(Effect.provide(layer))
          const info = yield* Registry.get({ registry, strict: true }).pipe(Effect.provide(layer))

          assert.strictEqual(current.reason._tag, "InvalidArgument")
          assert.strictEqual(unauthorized._tag, "AuthorizationError")
          assert.strictEqual(unauthorized.reason._tag, "MissingRoles")
          assert.strictEqual(
            plan.calls[0]?.data,
            encodeFunctionData({
              abi: Abis.v2.userRegistry,
              functionName: "upgradeToAndCall",
              args: [next.address, "0x"]
            })
          )
          assert.strictEqual(info.implementation, getAddress(next.address))
          assert.deepStrictEqual([deployed.build, info.build], ["latest", "unlisted"])
        }),
      { meta: { cases: ["M:A26"] } }
    )

    it.effect("refuses an emancipated registry's upgrade its upgrade set does not list, and decodes the revert", () =>
      Effect.gen(function*() {
        const { layer } = yield* signerOn(Accounts.alice)
        const next = yield* nextImplementation()
        const { value } = yield* Write.send(Registry.deploy({ emancipated: true })).pipe(Effect.provide(layer))

        const refused = yield* Effect.flip(
          Write.prepare(Registry.upgrade({ registry: value.registry, implementation: next.address }))
        ).pipe(Effect.provide(layer))
        const simulation = yield* Write.simulate(
          Write.fromCalls({ calls: [upgradeCall(value.registry, next.address)] })
        ).pipe(Effect.provide(layer))
        const reverted = simulation.steps[0]?.error

        assert.strictEqual(refused.reason._tag, "UpgradeNotApproved")
        assert.isFalse(simulation.ok)
        assert.strictEqual(reverted?._tag, "InputError")
        assert.strictEqual(reverted?.reason._tag, "UpgradeNotApproved")
        assert.strictEqual(reverted?.reason.detail, undefined)
      }))

    it.effect("decodes an upgrade that nests another (contracts-v2 #506), which ensforge never plans", () =>
      Effect.gen(function*() {
        const { layer } = yield* signerOn(Accounts.alice)
        const next = yield* nextImplementation()
        const { value } = yield* Write.send(Registry.deploy()).pipe(Effect.provide(layer))
        const nested = upgradeCall(value.registry, next.address).data

        const simulation = yield* Write.simulate(
          Write.fromCalls({ calls: [upgradeCall(value.registry, next.address, nested)] })
        ).pipe(Effect.provide(layer))
        const reverted = simulation.steps[0]?.error

        assert.isFalse(simulation.ok)
        assert.strictEqual(reverted?._tag, "InputError")
        assert.strictEqual(reverted?.reason._tag, "UpgradeNotApproved")
        assert.strictEqual(reverted?.reason.detail, "an upgrade cannot call another upgrade")
      }))

    it.effect("sets a registry's URI, with and without a renderer", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const bob = yield* signerOn(Accounts.bob)
        const { name } = yield* l1.fixtures.byId("v2.registered")
        yield* Write.send(Registry.deploy({ attachTo: name })).pipe(Effect.provide(layer))
        const renderer = getAddress(l1.ensV2.ensUriRenderer.address)
        const read = Registry.get({ name, strict: true }).pipe(
          Effect.map(({ renderer, uri }) => ({ uri, renderer })),
          Effect.provide(layer)
        )

        // A new UserRegistry starts with its implementation's default renderer.
        const initial = yield* read
        yield* Write.send(Registry.setUri({ name, uri: "https://one.example/{id}" })).pipe(Effect.provide(layer))
        const plain = yield* read
        yield* Write.send(Registry.setUri({ name, uri: "https://two.example/{id}", renderer })).pipe(
          Effect.provide(layer)
        )
        const rendered = yield* read
        yield* Write.send(Registry.setUri({ name, uri: "https://three.example/{id}" })).pipe(Effect.provide(layer))
        const kept = yield* read
        yield* Write.send(Registry.setUri({ name, uri: "https://four.example/{id}", renderer: null })).pipe(
          Effect.provide(layer)
        )
        const cleared = yield* read
        const unauthorized = yield* Effect.flip(Write.prepare(Registry.setUri({ name, uri: "x" })))
          .pipe(Effect.provide(bob.layer))

        assert.deepStrictEqual(plain, { uri: "https://one.example/{id}", renderer: initial.renderer })
        assert.deepStrictEqual(rendered, { uri: "https://two.example/{id}", renderer })
        assert.deepStrictEqual(kept, { uri: "https://three.example/{id}", renderer })
        assert.deepStrictEqual(cleared, { uri: "https://four.example/{id}", renderer: null })
        assert.strictEqual(unauthorized.reason._tag, "MissingRoles")
        assert.notStrictEqual(initial.renderer, renderer)
      }))
  }
)
