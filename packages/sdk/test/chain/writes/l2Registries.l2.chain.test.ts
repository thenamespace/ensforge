import { assert } from "@effect/vitest"
import { Plan, Write as PromiseWrite } from "@ensforge/sdk"
import { Approval, Name, Records, Resolver, Subname, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"

import { accounts } from "../../devnet/accounts.ts"
import { L2 } from "../../devnet/index.ts"
import { l2Client } from "../reads/reads.test-utils.ts"

const signing = (account: typeof accounts.alice) => l2Client({ client: { account, storage: Plan.memoryStorage() } })

DevnetTest.layer(L2)("writes on Celonames, Durin and Namespace names, on their L2", (it) => {
  it.layer(DevnetTest.isolated(L2), { buildPerTest: true })((it) => {
    it.effect(
      "transfers a Namespace, a Durin and a Celonames name's registry token on their L2",
      () =>
        Effect.gen(function*() {
          const { l2, layer } = yield* signing(accounts.alice)
          const names = yield* Effect.all([
            l2.base.l2Fixtures.byId("namespaces.namespace.base.active"),
            l2.base.l2Fixtures.byId("namespaces.durin.active"),
            l2.celo.l2Fixtures.byId("namespaces.celonames.active")
          ])

          const plans = yield* Effect.forEach(names, ({ name }) =>
            Effect.tap(Write.prepare(Name.transfer({ name, to: accounts.bob.address })), (plan) =>
              Write.send(plan))).pipe(Effect.provide(layer))
          const owners = yield* Effect.forEach(names, ({ name }) =>
            Effect.map(Name.get({ name }), (state) =>
              state.owner)).pipe(Effect.provide(layer))

          assert.deepStrictEqual(
            plans.map((plan) =>
              plan.chainId
            ),
            [l2.base.chainId, l2.base.chainId, l2.celo.chainId]
          )
          assert.deepStrictEqual(owners, Arr.makeBy(3, () => accounts.bob.address))
        }),
      { meta: { cases: ["N20"] } }
    )

    it.effect(
      "approves a Namespace name's token on Base, and the approved address transfers it",
      () =>
        Effect.gen(function*() {
          const alice = yield* signing(accounts.alice)
          const bob = yield* signing(accounts.bob)
          const { name } = yield* alice.l2.base.l2Fixtures.byId("namespaces.namespace.base.active")

          yield* Write.send(Approval.setToken({ name, to: accounts.bob.address })).pipe(Effect.provide(alice.layer))
          const approved = yield* Approval.getToken({ name }).pipe(Effect.provide(alice.layer))
          yield* Write.send(Name.transfer({ name, to: accounts.carol.address })).pipe(Effect.provide(bob.layer))
          const { owner } = yield* Name.get({ name }).pipe(Effect.provide(alice.layer))

          assert.strictEqual(approved, accounts.bob.address)
          assert.strictEqual(owner, accounts.carol.address)
        }),
      { meta: { cases: ["N20"] } }
    )

    it.effect(
      "writes the records of a Namespace and a Durin name to their resolvers on Base",
      () =>
        Effect.gen(function*() {
          const { l2, layer } = yield* signing(accounts.alice)
          const names = yield* Effect.all([
            l2.base.l2Fixtures.byId("namespaces.namespace.base.active"),
            l2.base.l2Fixtures.byId("namespaces.durin.active")
          ])

          const plans = yield* Effect.forEach(names, ({ name }) =>
            Effect.tap(Write.prepare(Records.set({ name, texts: { com_ens: "written" } })), (plan) =>
              Write.send(plan))).pipe(Effect.provide(layer))
          const texts = yield* Effect.forEach(names, ({ name }) =>
            Effect.map(Records.get({ name, texts: ["com_ens"] }), (records) =>
              records.texts["com_ens"])).pipe(
              Effect.provide(layer)
            )

          assert.deepStrictEqual(
            plans.map((plan) =>
              plan.chainId
            ),
            [l2.base.chainId, l2.base.chainId]
          )
          assert.deepStrictEqual(texts, ["written", "written"])
        }),
      { meta: { cases: ["N20"] } }
    )

    it.effect(
      "refuses a transfer by a stranger, of an expired name, and through a route, before signing",
      () =>
        Effect.gen(function*() {
          const alice = yield* signing(accounts.alice)
          const bob = yield* signing(accounts.bob)
          const { name } = yield* alice.l2.base.l2Fixtures.byId("namespaces.namespace.base.active")
          const expired = yield* alice.l2.base.l2Fixtures.byId("namespaces.namespace.base.expired")
          const transfer = (name: string) => Name.transfer({ name, to: accounts.carol.address })

          const stranger = yield* Effect.flip(Write.prepare(transfer(name))).pipe(Effect.provide(bob.layer))
          const lapsed = yield* Effect.flip(Write.prepare(transfer(expired.name))).pipe(Effect.provide(alice.layer))
          const routed = yield* Effect.flip(
            Write.prepare(transfer(name), { via: PromiseWrite.via({ id: "relayer" }) })
          ).pipe(Effect.provide(alice.layer))

          assert.deepInclude(stranger, { _tag: "AuthorizationError", account: accounts.bob.address })
          assert.strictEqual(stranger.reason._tag, "NotOwner")
          assert.strictEqual(lapsed.reason._tag, "NameExpired")
          assert.strictEqual(routed.reason._tag, "UnsupportedOnDeployment")
        }),
      { meta: { cases: ["N20"] } }
    )

    it.effect(
      "refuses subname, resolver and TTL changes on a Namespace and a Durin name, naming their L2",
      () =>
        Effect.gen(function*() {
          const { l2, layer } = yield* signing(accounts.alice)
          const names = yield* Effect.all([
            l2.base.l2Fixtures.byId("namespaces.namespace.base.active"),
            l2.base.l2Fixtures.byId("namespaces.durin.active")
          ])

          const refusals = yield* Effect.forEach(names, ({ name }) =>
            Effect.all([
              Effect.flip(Write.prepare(Subname.create({ name: `new.${name}` }))),
              Effect.flip(Write.prepare(Resolver.set({ name, resolver: null }))),
              Effect.flip(Write.prepare(Name.setTtl({ name, ttl: 60n }))),
              Effect.flip(Write.prepare(Subname.update({ name, resolver: null }))),
              Effect.flip(Write.prepare(Subname.remove({ name })))
            ])).pipe(Effect.provide(layer))

          for (const error of refusals.flat()) {
            assert.strictEqual(error.reason._tag, "NameExternal")
            assert.deepInclude(error.reason, { chainId: l2.base.chainId })
          }
        }),
      { meta: { cases: ["N21"] } }
    )
  })
})
