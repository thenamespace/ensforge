import { assert } from "@effect/vitest"
import { Name, Records, Resolver } from "@ensforge/sdk/effect"
import { L2 } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { l2Records } from "@ensforge/testing/internal/fixtures/builders/l2"
import { days } from "@ensforge/testing/internal/fixtures/durations"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { l2Client } from "./reads.test-utils.ts"

DevnetTest.layer(L2)("Name and Records reads of L2 namespace names", (it) => {
  it.effect(
    "reads a Basenames subname's owner from the Base registry and its expiry from its second-level parent",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* l2Client()
        const fixture = yield* l2.base.l2Fixtures.byId("namespaces.basenames.subname")

        const [subname, parent] = yield* Effect.all([
          Name.get({ name: fixture.name }),
          Name.get({ name: "subparent.base.eth" })
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual([subname.kind, subname.status, subname.chainId, subname.owner, subname.registry], [
          "l2",
          "registered",
          l2.base.chainId,
          factAddress(fixture.facts, "owner"),
          l2.base.l2Namespaces.basenames?.registry.address ?? null
        ])
        assert.isNotNull(parent.expiry)
        assert.strictEqual(subname.expiry, parent.expiry)
      }),
    { meta: { cases: ["N04"] } }
  )

  it.effect(
    "reads a Basename on the legacy L2Resolver from its own resolver, on Base and through the gateway",
    () =>
      Effect.gen(function*() {
        const [direct, ethereum] = yield* Effect.all([l2Client(), l2Client({ l1Only: true })])
        const fixture = yield* direct.l2.base.l2Fixtures.byId("namespaces.basenames.legacy")
        const expected = l2Records(fixture.name, factAddress(fixture.facts, "owner"))

        const read = Effect.all([
          Records.get({ name: fixture.name, texts: ["url"], addresses: ["eth"] }),
          Resolver.get({ name: fixture.name })
        ])
        const [onL2, info] = yield* read.pipe(Effect.provide(direct.layer))
        const [throughGateway] = yield* read.pipe(Effect.provide(ethereum.layer))

        assert.strictEqual(info?.address, factAddress(fixture.facts, "resolver"))
        assert.strictEqual(onL2.resolver, factAddress(fixture.facts, "resolver"))
        assert.deepStrictEqual([onL2.texts.url, onL2.addresses.eth], [expected.url, expected.eth])
        assert.deepStrictEqual([throughGateway.texts.url, throughGateway.addresses.eth], [expected.url, expected.eth])
      }),
    { meta: { cases: ["N05"] } }
  )

  it.effect(
    "reads a Linea name in grace with its holder, then without one once the 90-day grace period ends",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* l2Client()
        const [grace, expired] = yield* Effect.forEach(
          ["namespaces.linea.grace", "namespaces.linea.expired"],
          l2.linea.l2Fixtures.byId
        )
        const graceExpiry = BigInt(String(grace.facts["expiry"]))

        const [inGrace, pastGrace] = yield* Effect.forEach([grace, expired], (fixture) =>
          Name.get({ name: fixture.name })).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          [inGrace.status, inGrace.owner, inGrace.wrapped, inGrace.expiry, inGrace.gracePeriodEnd, inGrace.available],
          ["grace", factAddress(grace.facts, "owner"), true, graceExpiry, graceExpiry + days(90n), false]
        )
        assert.deepStrictEqual([pastGrace.status, pastGrace.owner, pastGrace.available], ["expired", null, true])
      }),
    { meta: { cases: ["N07"] } }
  )

  it.effect(
    "reads a Linea subname's owner from the NameWrapper, under its wrapped parent",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* l2Client()
        const fixture = yield* l2.linea.l2Fixtures.byId("namespaces.linea.subname")

        const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.deepStrictEqual([state.kind, state.status, state.chainId, state.owner, state.wrapped], [
          "l2",
          "registered",
          l2.linea.chainId,
          factAddress(fixture.facts, "owner"),
          true
        ])
        assert.deepStrictEqual(
          state.location?.kind === "l2" ? [state.location.id, state.location.parent] : null,
          ["linea", "linea.eth"]
        )
      }),
    { meta: { cases: ["N08"] } }
  )

  it.effect(
    "reads expired Celonames and Namespace names without an owner or a grace period",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* l2Client()
        const fixtures = yield* Effect.all([
          l2.celo.l2Fixtures.byId("namespaces.celonames.expired"),
          l2.base.l2Fixtures.byId("namespaces.namespace.base.expired")
        ])

        const states = yield* Effect.forEach(fixtures, (fixture) => Name.get({ name: fixture.name })).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(
          states.map((state) => [state.status, state.owner, state.expiry, state.gracePeriodEnd, state.available]),
          fixtures.map((fixture) => ["expired", null, BigInt(String(fixture.facts["expiry"])), null, true])
        )
      }),
    { meta: { cases: ["N10", "N17"] } }
  )

  it.effect(
    "reads a Durin name's other records while the profiles its registry lacks read as null",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* l2Client()
        const fixture = yield* l2.base.l2Fixtures.byId("namespaces.durin.active")

        const records = yield* Records.get({
          name: fixture.name,
          texts: ["url"],
          nameRecord: true,
          pubkey: true,
          interfaces: ["0x01ffc9a7"]
        }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          [records.texts.url, records.nameRecord, records.pubkey, records.interfaces["0x01ffc9a7"]],
          [l2Records(fixture.name, factAddress(fixture.facts, "owner")).url, null, null, null]
        )
      }),
    { meta: { cases: ["N12"] } }
  )

  it.effect(
    "fails a strict read of each profile a Durin registry lacks with ResolverProfileUnsupported",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* l2Client()
        const fixture = yield* l2.base.l2Fixtures.byId("namespaces.durin.active")

        const errors = yield* Effect.all([
          Effect.flip(Records.get({ name: fixture.name, nameRecord: true, strict: true })),
          Effect.flip(Records.get({ name: fixture.name, pubkey: true, strict: true })),
          Effect.flip(Records.get({ name: fixture.name, interfaces: ["0x01ffc9a7"], strict: true }))
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          errors.map((error) => [error._tag, error.reason.code]),
          Array.from({ length: 3 }, () => ["ResolverError", "RESOLVER_PROFILE_UNSUPPORTED"])
        )
      }),
    { meta: { cases: ["N12"] } }
  )
})
