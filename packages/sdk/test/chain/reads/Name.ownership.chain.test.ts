import { assert } from "@effect/vitest"
import { Name, Resolver } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { accounts } from "../../devnet/accounts.ts"
import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { Mainnet } from "../../devnet/index.ts"
import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("Name reads of ENSv1 ownership on the Mainnet devnet", (it) => {
  it.effect(
    "reads a name only the 2017 registry holds through its fallback, and drops its old resolver once re-created",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const [relic, moved] = yield* Effect.forEach(["v1.old-registry", "v1.old-registry.migrated"], l1.fixtures.byId)

        const [relicState, movedState] = yield* Effect.forEach(
          [relic, moved],
          (fixture) => Name.get({ name: fixture?.name ?? "" })
        ).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          [relicState?.kind, relicState?.owner, relicState?.manager, relicState?.resolver, relicState?.ttl],
          [
            "v1-unwrapped",
            accounts.alice.address,
            accounts.alice.address,
            factAddress(relic?.facts ?? {}, "resolver"),
            0n
          ]
        )
        // Re-creating the name in the current registry retracts the resolver the 2017 registry pointed to.
        assert.deepStrictEqual([movedState?.kind, movedState?.owner, movedState?.manager, movedState?.resolver], [
          "v1-unwrapped",
          accounts.bob.address,
          accounts.bob.address,
          null
        ])
      }),
    { meta: { cases: ["O01", "O02"] } }
  )

  it.effect(
    "reads the registrar token holder as the owner when the registry names someone else or no one",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixtures = yield* Effect.forEach(
          ["v1.unwrapped.transferred", "v1.unwrapped.registrar-only"],
          l1.fixtures.byId
        )

        const states = yield* Effect.forEach(fixtures, (fixture) => Name.get({ name: fixture.name })).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(states.map((state) => [state.status, state.owner, state.registrant, state.manager]), [
          ["registered", accounts.bob.address, accounts.bob.address, accounts.alice.address],
          ["registered", accounts.alice.address, accounts.alice.address, null]
        ])
      }),
    { meta: { cases: ["O03", "O04"] } }
  )

  it.effect(
    "reports the registrar's expiry for a wrapped name the legacy controller renewed, and the wrapper's lapsed holder",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v1.wrapped.desynced")

        const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

        // The NameWrapper's own expiry passed, so it reports no holder until `renew` resyncs it with the registrar.
        assert.deepStrictEqual([state.kind, state.status, state.owner, state.renewable], [
          "v1-wrapped",
          "registered",
          null,
          true
        ])
        assert.strictEqual(state.expiry, BigInt(String(fixture.facts["registrarExpiry"])))
      }),
    { meta: { cases: ["O07", "O08"] } }
  )

  it.effect("reads wrapped and unwrapped children under parents of the other kind", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixtures = yield* Effect.forEach(
        ["v1.wrapped.sub.unwrapped-parent", "v1.unwrapped.sub.wrapped-parent"],
        l1.fixtures.byId
      )
      const names = fixtures.flatMap((fixture) => [fixture.name, String(fixture.facts["parent"])])

      const states = yield* Effect.forEach(names, (name) => Name.get({ name })).pipe(Effect.provide(layer))

      assert.deepStrictEqual(states.map((state) => [state.kind, state.owner, state.manager, state.wrapped]), [
        ["v1-wrapped", accounts.bob.address, null, true],
        ["v1-unwrapped", accounts.alice.address, accounts.alice.address, false],
        ["v1-unwrapped", accounts.bob.address, accounts.bob.address, false],
        ["v1-wrapped", accounts.alice.address, null, true]
      ])
    }), { meta: { cases: ["O10", "O11"] } })

  it.effect(
    "reads a subname whose registry owner was cleared as available, and keeps its resolver",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v1.subname.deleted")

        const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

        // The registry stores itself as the owner: the record still exists, with its resolver.
        assert.deepStrictEqual([state.status, state.owner, state.available, state.resolver], [
          "available",
          null,
          true,
          factAddress(fixture.facts, "resolver")
        ])
      }),
    { meta: { cases: ["O12"] } }
  )

  it.effect(
    "reads an ENSv1 name ENSv2 holds no reservation for as registrable on ENSv2 and its resolver as not serving",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v1.unwrapped")

        const [state, info] = yield* Effect.all([
          Name.get({ name: fixture.name }),
          Resolver.get({ name: fixture.name, strict: true })
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          [state.status, state.owner, state.reachable, state.available, state.renewable],
          ["registered", accounts.alice.address, false, true, false]
        )
        assert.deepStrictEqual([info.address, info.serving], [factAddress(fixture.facts, "resolver"), false])
      }),
    { meta: { cases: ["O19"] } }
  )

  it.effect(
    "reads an unwrapped name in grace as held by no one, with its manager, renewable and still served",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v1.unwrapped.grace")

        const [state, info] = yield* Effect.all([
          Name.get({ name: fixture.name }),
          Resolver.get({ name: fixture.name, strict: true })
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          [state.kind, state.status, state.owner, state.registrant, state.manager, state.available, state.renewable],
          ["v1-unwrapped", "grace", null, null, accounts.alice.address, false, true]
        )
        assert.strictEqual(state.expiry, fixture.facts["expiry"])
        assert.isTrue(info.serving)
      }),
    { meta: { cases: ["M:A5"] } }
  )

  it.effect(
    "reads ENSv1 names as renewable through ETHRenewerV1 only while ENSv2 reserves them, in grace and not after",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const ids = ["registration.v1-renewed-by-renewer", "v1.unwrapped.grace", "v1.unwrapped.premium", "v1.unwrapped"]
        const fixtures = yield* Effect.forEach(ids, l1.fixtures.byId)

        const states = yield* Effect.forEach(fixtures, (fixture) => Name.get({ name: fixture.name })).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(states.map((state) => [state.status, state.renewable]), [
          ["registered", true],
          ["grace", true],
          ["expired", false],
          ["registered", false]
        ])
        // The renewal in grace extends the original expiry.
        assert.strictEqual(
          states[0]?.expiry,
          BigInt(String(fixtures[0]?.facts["firstExpiry"])) + BigInt(String(fixtures[0]?.facts["renewedBy"]))
        )
      }),
    { meta: { cases: ["G12"] } }
  )

  it.effect(
    "reads a wrapped name in grace as still held by its NameWrapper token holder",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v1.wrapped.grace")

        const [state, info] = yield* Effect.all([
          Name.get({ name: fixture.name }),
          Resolver.get({ name: fixture.name, strict: true })
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual([state.status, state.owner, state.available, state.renewable], [
          "grace",
          accounts.alice.address,
          false,
          true
        ])
        assert.isTrue(info.serving)
      }),
    { meta: { cases: ["W07"] } }
  )

  it.effect(
    "reads a wrapped name past its wrapper expiry as held by no one, unless its parent still controls it",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixtures = yield* Effect.forEach(["v1.wrapped.expired", "v1.wrapped.sub.expired"], l1.fixtures.byId)

        const states = yield* Effect.forEach(fixtures, (fixture) => Name.get({ name: fixture.name })).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(states.map((state) => [state.kind, state.status, state.owner, state.available]), [
          ["v1-wrapped", "expired", null, true],
          ["v1-wrapped", "registered", accounts.bob.address, false]
        ])
      }),
    { meta: { cases: ["W08", "M:A12"] } }
  )

  it.effect(
    "reads a locked wrapped name like any wrapped name, whatever fuses it burned",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const ids = [
          "v1.wrapped.locked",
          "v1.wrapped.locked.cannot-transfer",
          "v1.wrapped.locked.cannot-set-resolver",
          "v1.wrapped.locked.cannot-set-ttl",
          "v1.wrapped.locked.cannot-create-subdomain",
          "v1.wrapped.locked.cannot-burn-fuses",
          "v1.wrapped.locked.cannot-approve",
          "v1.wrapped.locked.all"
        ]
        const fixtures = yield* Effect.forEach(ids, l1.fixtures.byId)

        const states = yield* Effect.forEach(fixtures, (fixture) => Name.get({ name: fixture.name })).pipe(
          Effect.provide(layer)
        )

        for (const [index, state] of states.entries()) {
          assert.deepStrictEqual(
            [state.kind, state.status, state.owner, state.manager, state.wrapped, state.expiry],
            ["v1-wrapped", "registered", accounts.alice.address, null, true, fixtures[index]?.facts["expiry"]],
            ids[index]
          )
        }
      }),
    { meta: { cases: ["M:A8"] } }
  )

  it.effect(
    "reads registry-only subnames at depth 2 and 3 with no registrar token or expiry",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v1.subname")

        const states = yield* Effect.forEach(
          [String(fixture.facts["parent"]), fixture.name],
          (name) => Name.get({ name })
        ).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          states.map((
            state
          ) => [state.kind, state.owner, state.manager, state.registrant, state.tokenId, state.expiry]),
          [
            ["v1-unwrapped", accounts.alice.address, accounts.alice.address, null, null, null],
            ["v1-unwrapped", accounts.bob.address, accounts.bob.address, null, null, null]
          ]
        )
        assert.deepStrictEqual(states.map((state) => state.reachable), [true, true])
      }),
    { meta: { cases: ["M:A4", "H24"] } }
  )
})
