import { assert } from "@effect/vitest"
import { Name as Helpers } from "@ensforge/sdk"
import { Name } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { labelhash } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { Mainnet } from "../../devnet/index.ts"
import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("Name reads on the Mainnet devnet", (it) => {
  it.effect(
    "reads the registrant and the manager of an unwrapped ENSv1 name",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v1.unwrapped.manager")

        const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.strictEqual(state.kind, "v1-unwrapped")
        assert.strictEqual(state.protocol, "v1")
        assert.strictEqual(state.status, "registered")
        assert.strictEqual(state.owner, factAddress(fixture.facts, "registrant"))
        assert.strictEqual(state.registrant, factAddress(fixture.facts, "registrant"))
        assert.strictEqual(state.manager, factAddress(fixture.facts, "manager"))
        assert.strictEqual(state.chainId, l1.chainId)
        assert.isNull(state.location)
        assert.isTrue(state.reachable)
      }),
    { meta: { cases: ["M:A3"] } }
  )

  it.effect(
    "reads an ENSv1 name ENSv2 holds no reservation for as unreachable",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v1.unwrapped")

        const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.strictEqual(state.kind, "v1-unwrapped")
        assert.strictEqual(state.owner, accounts.alice.address)
        assert.isFalse(state.reachable)
      }),
    { meta: { cases: ["M:A2"] } }
  )

  it.effect(
    "reads a wrapped name whose registration lapsed into grace",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v1.wrapped.grace")

        const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.strictEqual(state.kind, "v1-wrapped")
        assert.strictEqual(state.status, "grace")
        assert.isTrue(state.wrapped)
        assert.isNull(state.manager)
      }),
    { meta: { cases: ["M:A13"] } }
  )

  it.effect("follows an ENSv2 name through registration, grace and expiry", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixtures = yield* Effect.forEach(["v2.registered", "v2.grace", "v2.expired"], l1.fixtures.byId)

      const states = yield* Effect.forEach(fixtures, (fixture) => Name.get({ name: fixture.name })).pipe(
        Effect.provide(layer)
      )

      assert.deepStrictEqual(states.map((state) => [state.kind, state.status, state.owner]), [
        ["v2-native", "registered", accounts.alice.address],
        ["v2-native", "grace", null],
        ["v2-native", "expired", null]
      ])
      assert.deepStrictEqual(
        states.map((state) => state.tokenId),
        fixtures.map((fixture) => BigInt(String(fixture.facts["tokenId"])))
      )
      assert.deepStrictEqual(states.map((state) => state.available), [false, false, true])
    }), { meta: { cases: ["M:A14", "M:A15", "M:A16"] } })

  it.effect("reads a migrated name on ENSv2", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("migration.unwrapped")

      const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

      assert.strictEqual(state.kind, "v2-migrated")
      assert.strictEqual(state.protocol, "v2")
      assert.strictEqual(state.owner, accounts.alice.address)
      assert.isTrue(state.migrated)
    }), { meta: { cases: ["M:A20"] } })

  it.effect(
    "resolves a subname only until the earliest expiry among it and the ancestors it depends on",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixtures = yield* Effect.forEach(
          ["v2.subname.no-expiry", "v1.subname", "v2.registered", "dns.imported.subname"],
          l1.fixtures.byId
        )
        const [v2Parent, v1Parent] = [fixtures[0]?.name ?? "", fixtures[1]?.name ?? ""].map((name) =>
          name.split(".").slice(-2).join(".")
        )

        const [states, parents] = yield* Effect.all([
          Effect.forEach(fixtures, (fixture) => Name.get({ name: fixture.name })),
          Effect.forEach([v2Parent ?? "", v1Parent ?? ""], (name) => Name.get({ name }))
        ]).pipe(Effect.provide(layer))

        // An ENSv2 subname that never expires stops with its parent; an ENSv1 one with its `.eth` second-level name.
        assert.deepStrictEqual(states.map((state) => [state.expiry, state.resolvesUntil]), [
          [null, parents[0]?.expiry],
          [null, parents[1]?.expiry],
          [states[2]?.expiry, states[2]?.expiry],
          [null, null]
        ])
        assert.isNotNull(parents[0]?.expiry ?? null)
        assert.isNotNull(parents[1]?.expiry ?? null)
      }),
    { meta: { cases: ["H26"] } }
  )

  it.effect(
    "reads an ENSv1 name ENSv2 reserved as ENSv1's, reached through the ENSv1 bridge",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v2.reserved")

        const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.strictEqual(state.kind, "v1-unwrapped")
        assert.strictEqual(state.status, "registered")
        assert.strictEqual(state.owner, accounts.alice.address)
        assert.isTrue(state.reachable)
        assert.isFalse(state.available)
      }),
    { meta: { cases: ["M:A23", "O18"] } }
  )

  it.effect("reads a name nobody registered as available", () =>
    Effect.gen(function*() {
      const { layer } = yield* mainnetClient

      const state = yield* Name.get({ name: "never-registered-anywhere.eth" }).pipe(Effect.provide(layer))

      assert.strictEqual(state.kind, "available")
      assert.strictEqual(state.status, "available")
      assert.isTrue(state.available)
      assert.isNull(state.owner)
      assert.isNull(state.inheritedResolver)
    }), { meta: { cases: ["M:A1"] } })

  it.effect(
    "reads a name given with an encoded label like the name itself",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v1.unwrapped.manager")
        const [label, ...parent] = fixture.name.split(".")
        const encoded = [Helpers.fromLabelhash(labelhash(label ?? "")), ...parent].join(".")

        const [plain, hashed] = yield* Effect.all([Name.get({ name: fixture.name }), Name.get({ name: encoded })]).pipe(
          Effect.provide(layer)
        )

        assert.strictEqual(hashed.name, encoded)
        assert.deepStrictEqual({ ...hashed, name: fixture.name }, plain)
      }),
    { meta: { cases: ["M:C6"] } }
  )

  it.effect("fails with InvalidName for the root and for names ENSIP-15 rejects", () =>
    Effect.gen(function*() {
      const { layer } = yield* mainnetClient

      const errors = yield* Effect.forEach(["", "a..eth"], (name) => Effect.flip(Name.get({ name }))).pipe(
        Effect.provide(layer)
      )

      assert.deepStrictEqual(errors.map((error) => [error._tag, error.reason._tag, error.operation]), [
        ["InputError", "InvalidName", "Name.get"],
        ["InputError", "InvalidName", "Name.get"]
      ])
    }), { meta: { cases: ["M:C1", "L30", "L31"] } })

  it.effect("finds no location for names in ENS", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("v2.registered")

      const location = yield* Name.getLocation({ name: fixture.name }).pipe(Effect.provide(layer))

      assert.isNull(location)
    }))

  it.effect(
    "recovers the labels ENSv2 registered from the LabelStore",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v2.registered")
        const label = fixture.name.split(".")[0] ?? ""

        const [known, unknown] = yield* Effect.all([
          Name.getLabel({ labelhash: labelhash(label) }),
          Name.getLabel({ labelhash: labelhash("never-registered-anywhere") })
        ]).pipe(Effect.provide(layer))

        assert.strictEqual(known, label)
        assert.isNull(unknown)
      }),
    { meta: { cases: ["M:C6"] } }
  )

  it.effect("fails with InvalidArgument for a labelhash that is not 32 bytes", () =>
    Effect.gen(function*() {
      const { layer } = yield* mainnetClient

      const error = yield* Effect.flip(Name.getLabel({ labelhash: "0x1234" })).pipe(Effect.provide(layer))

      assert.strictEqual(error._tag, "InputError")
      assert.strictEqual(error.reason._tag, "InvalidArgument")
    }))
})
