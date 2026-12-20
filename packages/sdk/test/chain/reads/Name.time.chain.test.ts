import { assert } from "@effect/vitest"
import { Name } from "@ensforge/sdk/effect"
import { ChainClock } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { accounts } from "../../devnet/accounts.ts"
import { days } from "../../devnet/fixtures/durations.ts"
import { Mainnet } from "../../devnet/index.ts"
import { mainnetClient } from "./reads.test-utils.ts"

// Every test moves the chain's clock: each starts from the devnet's baseline.
DevnetTest.layer(Mainnet)("Name reads at expiry boundaries on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "expires an ENSv1 .eth name at its expiry second and ends its grace one second after expiry + 90 days",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* mainnetClient
          const fixture = yield* l1.fixtures.byId("v1.unwrapped")
          const expiry = BigInt(String(fixture.facts["expiry"]))
          const graceEnd = expiry + days(90n)

          const states = yield* Effect.forEach(
            [expiry - 1n, expiry, expiry + 1n, graceEnd - 1n, graceEnd, graceEnd + 1n],
            (timestamp) =>
              ChainClock.warp(Mainnet, timestamp).pipe(
                Effect.andThen(Name.get({ name: fixture.name })),
                Effect.provide(layer)
              )
          )

          assert.deepStrictEqual(states.map((state) => [state.status, state.owner, state.registrant]), [
            ["registered", accounts.alice.address, accounts.alice.address],
            ["grace", null, null],
            ["grace", null, null],
            ["grace", null, null],
            ["grace", null, null],
            ["expired", null, null]
          ])
          assert.strictEqual(states[0]?.gracePeriodEnd, graceEnd)
        }),
      { meta: { cases: ["T01", "M:E1", "M:E2", "M:E3"] } }
    )

    it.effect(
      "keeps a reserved ENSv1 .eth name renewable and unavailable through expiry + 90 days, then frees it",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* mainnetClient
          const fixture = yield* l1.fixtures.byId("v1.unwrapped.grace")
          const graceEnd = BigInt(String(fixture.facts["expiry"])) + days(90n)

          const states = yield* Effect.forEach(
            [graceEnd, graceEnd + 1n],
            (timestamp) =>
              ChainClock.warp(Mainnet, timestamp).pipe(
                Effect.andThen(Name.get({ name: fixture.name })),
                Effect.provide(layer)
              )
          )

          assert.deepStrictEqual(states.map((state) => [state.status, state.available, state.renewable]), [
            ["grace", false, true],
            ["expired", true, false]
          ])
        }),
      { meta: { cases: ["T02", "M:E2", "M:E3"] } }
    )

    it.effect(
      "keeps the holder of a wrapped .eth name at its wrapper expiry second, and drops it one second later",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* mainnetClient
          const fixture = yield* l1.fixtures.byId("v1.wrapped")
          const wrapperExpiry = BigInt(String(fixture.facts["wrapperExpiry"]))

          const states = yield* Effect.forEach(
            [wrapperExpiry, wrapperExpiry + 1n],
            (timestamp) =>
              ChainClock.warp(Mainnet, timestamp).pipe(
                Effect.andThen(Name.get({ name: fixture.name })),
                Effect.provide(layer)
              )
          )

          // The NameWrapper's expiry is the registrar's grace end: the token outlives the registration by 90 days.
          assert.deepStrictEqual(states.map((state) => [state.status, state.owner, state.gracePeriodEnd]), [
            ["grace", accounts.alice.address, wrapperExpiry],
            ["expired", null, wrapperExpiry]
          ])
        }),
      { meta: { cases: ["T03", "M:E2", "M:E3"] } }
    )

    it.effect(
      "expires an ENSv2 name at its expiry second and makes it available when the 28-day grace ends",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* mainnetClient
          const fixture = yield* l1.fixtures.byId("v2.registered")
          const expiry = BigInt(String(fixture.facts["expiry"]))
          const graceEnd = expiry + days(28n)

          const states = yield* Effect.forEach(
            [expiry - 1n, expiry, expiry + 1n, graceEnd - 1n, graceEnd, graceEnd + 1n],
            (timestamp) =>
              ChainClock.warp(Mainnet, timestamp).pipe(
                Effect.andThen(Name.get({ name: fixture.name })),
                Effect.provide(layer)
              )
          )

          assert.deepStrictEqual(states.map((state) => [state.status, state.owner, state.available]), [
            ["registered", accounts.alice.address, false],
            ["grace", null, false],
            ["grace", null, false],
            ["grace", null, false],
            ["expired", null, true],
            ["expired", null, true]
          ])
          assert.strictEqual(states[0]?.gracePeriodEnd, graceEnd)
        }),
      { meta: { cases: ["T04", "T05", "M:E1", "M:E2", "M:E3"] } }
    )

    it.effect("reads status at the chain's time, a century ahead of the wall clock", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixtures = yield* Effect.forEach(["v1.unwrapped", "v2.registered"], l1.fixtures.byId)
        const wallClock = BigInt(Math.floor(Date.now() / 1000))

        yield* ChainClock.warp(Mainnet, wallClock + days(100n * 365n))
        const states = yield* Effect.forEach(fixtures, (fixture) => Name.get({ name: fixture.name })).pipe(
          Effect.provide(layer)
        )

        // By the wall clock both names are still registered.
        assert.isTrue(fixtures.every((fixture) => BigInt(String(fixture.facts["expiry"])) > wallClock))
        assert.deepStrictEqual(states.map((state) => [state.status, state.owner]), [
          ["expired", null],
          ["expired", null]
        ])
      }), { meta: { cases: ["T10"] } })

    it.effect(
      "reports no expiry for a wrapped name whose NameWrapper expiry is 0, and keeps its holder",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* mainnetClient
          const fixture = yield* l1.fixtures.byId("dns.imported.wrapped")

          const now = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))
          yield* ChainClock.warp(Mainnet, (yield* ChainClock.now(Mainnet)) + days(100n * 365n))
          const later = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

          // Expiry 0 is "never set", not 1970: the NameWrapper keeps a holder whose parent can still control it.
          assert.deepStrictEqual(
            [now, later].map((state) => [state.status, state.owner, state.expiry, state.gracePeriodEnd]),
            [
              ["registered", accounts.bob.address, null, null],
              ["registered", accounts.bob.address, null, null]
            ]
          )
        }),
      { meta: { cases: ["T13"] } }
    )
  })
})
