import { assert } from "@effect/vitest"
import { Name } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("Name reads across a name's lifecycle on the Mainnet devnet", (it) => {
  it.effect("reports no owner for an expired ENSv1 name, whose registry manager remains", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("v1.unwrapped.expired")

      const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

      assert.deepStrictEqual([state.status, state.owner, state.manager, state.available], [
        "expired",
        null,
        accounts.alice.address,
        true
      ])
    }), { meta: { cases: ["O05", "M:A6"] } })

  it.effect(
    "reports no owner for an expired ENSv2 name, and keeps its expiry and next resource",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v2.expired")

        const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

        // The registry records the last holder (`latestOwner`), which is history, not ownership.
        assert.deepStrictEqual([state.status, state.owner, state.available], ["expired", null, true])
        assert.strictEqual(state.expiry, fixture.facts["expiry"])
        assert.strictEqual(state.resource, (state.tokenId ?? 0n) + 1n)
      }),
    { meta: { cases: ["O15"] } }
  )

  it.effect(
    "reads an unregistered ENSv2 name as available, and one revived by its parent as reserved",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const [gone, revived] = yield* Effect.forEach(["v2.unregistered", "v2.unregistered.renewed"], l1.fixtures.byId)

        const [goneState, revivedState] = yield* Effect.forEach(
          [gone, revived],
          (fixture) => Name.get({ name: fixture?.name ?? "" })
        ).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          [goneState?.kind, goneState?.available, goneState?.resolver, goneState?.subregistry],
          ["available", true, null, null]
        )
        assert.deepStrictEqual(
          [revivedState?.status, revivedState?.available, revivedState?.resolver, revivedState?.subregistry],
          ["reserved", false, null, null]
        )
      }),
    { meta: { cases: ["O16", "O14", "M:A19"] } }
  )

  it.effect("reads the NameWrapper's holder of a wrapped name and of its subnames", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixtures = yield* Effect.forEach(
        ["v1.wrapped", "v1.wrapped.sub", "v1.wrapped.sub.locked"],
        l1.fixtures.byId
      )

      const states = yield* Effect.forEach(fixtures, (fixture) => Name.get({ name: fixture.name })).pipe(
        Effect.provide(layer)
      )

      assert.deepStrictEqual(
        states.map((state) => [state.kind, state.status, state.owner, state.manager, state.wrapped]),
        [
          ["v1-wrapped", "registered", accounts.alice.address, null, true],
          ["v1-wrapped", "registered", accounts.bob.address, null, true],
          ["v1-wrapped", "registered", accounts.bob.address, null, true]
        ]
      )
    }), { meta: { cases: ["M:A7", "M:A9", "M:A11"] } })

  it.effect(
    "keeps the holder of a wrapped subname past its expiry until its parent gives up control",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const ids = ["v1.wrapped.sub.expired", "v1.wrapped.sub.expired-emancipated", "v1.wrapped.sub.emancipated"]
        const fixtures = yield* Effect.forEach(ids, l1.fixtures.byId)

        const [stale, lapsed, emancipated] = yield* Effect.forEach(fixtures, (fixture) =>
          Name.get({ name: fixture.name })).pipe(Effect.provide(layer))

        // Without `PARENT_CANNOT_CONTROL` only the fuses lapse: the NameWrapper keeps the holder.
        assert.deepStrictEqual([stale?.status, stale?.owner, stale?.available], [
          "registered",
          accounts.bob.address,
          false
        ])
        // An emancipated subname past its expiry has no holder, and its parent can create it again.
        assert.deepStrictEqual([lapsed?.status, lapsed?.owner, lapsed?.available], ["expired", null, true])
        assert.deepStrictEqual([emancipated?.status, emancipated?.owner], ["registered", accounts.bob.address])
      }),
    { meta: { cases: ["W09", "W05", "M:A10"] } }
  )
})
