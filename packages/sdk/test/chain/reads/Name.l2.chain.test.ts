import { assert } from "@effect/vitest"
import { Name } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { L2 } from "../../devnet/index.ts"
import { l2Client, l2Names } from "./reads.test-utils.ts"

DevnetTest.layer(L2)("Name reads of L2 names", (it) => {
  it.effect(
    "reads every family's registered names on their L2",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* l2Client()
        const active = (yield* Effect.forEach(l2Names, (name) =>
          Effect.map(
            l2[name].l2Fixtures.where({ kind: "l2-name", state: "active" }),
            (fixtures) => fixtures.map((fixture) => ({ fixture, chainId: l2[name].chainId }))
          ))).flat()

        const states = yield* Effect.forEach(active, ({ fixture }) => Name.get({ name: fixture.name })).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(
          states.map((state) => [state.name, state.kind, state.protocol, state.status, state.chainId, state.owner]),
          active.map(({ chainId, fixture }) => [
            fixture.name,
            "l2",
            "l2",
            "registered",
            chainId,
            factAddress(fixture.facts, "owner")
          ])
        )
        assert.deepStrictEqual(
          states.map((state): string | null => state.location?.kind === "l2" ? state.location.id : null),
          active.map(({ fixture }) => fixture.tags["namespace"] ?? null)
        )
      }),
    { meta: { cases: ["N01", "N06", "N09", "N11", "N13", "N14", "N15"] } }
  )

  it.effect(
    "reads Basenames past expiry, in grace and then expired",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* l2Client()
        const fixtures = yield* Effect.forEach(
          ["namespaces.basenames.grace", "namespaces.basenames.expired"],
          l2.base.l2Fixtures.byId
        )

        const states = yield* Effect.forEach(fixtures, (fixture) => Name.get({ name: fixture.name })).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(states.map((state) => [state.status, state.owner, state.available]), [
          ["grace", null, false],
          ["expired", null, true]
        ])
        assert.deepStrictEqual(
          states.map((state) => state.expiry),
          fixtures.map((fixture) => BigInt(String(fixture.facts["expiry"])))
        )
      }),
    { meta: { cases: ["N02", "N03"] } }
  )

  it.effect(
    "reads an L2 the client does not reach as its location only",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* l2Client({ l1Only: true })
        const fixture = yield* l2.base.l2Fixtures.byId("namespaces.basenames.active")

        const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.strictEqual(state.kind, "l2")
        assert.strictEqual(state.status, "external")
        assert.strictEqual(state.chainId, l2.base.chainId)
        assert.isNull(state.owner)
        assert.deepStrictEqual(state.location, {
          kind: "l2",
          id: "basenames",
          parent: "base.eth",
          chainId: l2.base.chainId,
          registry: l2.base.l2Namespaces.basenames?.registry.address ?? null
        })
      }),
    { meta: { cases: ["N18"] } }
  )

  it.effect(
    "reads a name under a Namespace off-chain parent as off-chain, without contacting its gateway",
    () =>
      Effect.gen(function*() {
        const { layer } = yield* l2Client()

        const [state, location] = yield* Effect.all([
          Name.get({ name: "anyone.ns-offchain.eth" }),
          Name.getLocation({ name: "anyone.ns-offchain.eth" })
        ]).pipe(Effect.provide(layer))

        assert.strictEqual(state.kind, "offchain")
        assert.strictEqual(state.status, "external")
        assert.deepStrictEqual(state.location, { kind: "offchain", provider: null, parent: "ns-offchain.eth" })
        assert.deepStrictEqual(location, state.location)
      }),
    { meta: { cases: ["N16"] } }
  )

  it.effect(
    "finds a Durin name's L2 registry through its Ethereum resolver",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* l2Client()
        const fixture = yield* l2.base.l2Fixtures.byId("namespaces.durin.active")

        const location = yield* Name.getLocation({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.strictEqual(location?.kind, "l2")
        assert.strictEqual(location?.kind === "l2" ? location.id : undefined, "durin")
        assert.strictEqual(location?.kind === "l2" ? location.chainId : undefined, l2.base.chainId)
        assert.isNotNull(location?.kind === "l2" ? location.registry : null)
      }),
    { meta: { cases: ["N11"] } }
  )
})
