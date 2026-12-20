import { assert } from "@effect/vitest"
import { Plan } from "@ensforge/sdk"
import { Approval, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { accounts } from "../../devnet/accounts.ts"
import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { L2 } from "../../devnet/index.ts"
import { l2Client } from "../reads/reads.test-utils.ts"

const signing = (account: typeof accounts.alice) => l2Client({ client: { account, storage: Plan.memoryStorage() } })

DevnetTest.layer(L2)("Approval on Basenames and Linea names, on their L2", (it) => {
  it.layer(DevnetTest.isolated(L2), { buildPerTest: true })((it) => {
    it.effect(
      "approves a resolver delegate of a Basename and a Linea name on their L2, and refuses another account's",
      () =>
        Effect.gen(function*() {
          const alice = yield* signing(accounts.alice)
          const bob = yield* signing(accounts.bob)
          const names = yield* Effect.all([
            alice.l2.base.l2Fixtures.byId("namespaces.basenames.active"),
            alice.l2.linea.l2Fixtures.byId("namespaces.linea.active")
          ])

          const refused = yield* Effect.flip(
            Write.prepare(Approval.setDelegate({ name: names[0].name, delegate: accounts.bob.address, approved: true }))
          ).pipe(Effect.provide(bob.layer))
          const plans = yield* Effect.forEach(names, ({ name }) =>
            Effect.tap(
              Write.prepare(Approval.setDelegate({ name, delegate: accounts.bob.address, approved: true })),
              (plan) => Write.send(plan)
            )).pipe(Effect.provide(alice.layer))
          const delegated = yield* Effect.forEach(
            names,
            ({ name }) => Approval.getDelegate({ name, delegate: accounts.bob.address })
          ).pipe(Effect.provide(alice.layer))

          assert.strictEqual(refused.reason._tag, "NotOwner")
          assert.deepStrictEqual(plans.map((plan) => plan.chainId), [alice.l2.base.chainId, alice.l2.linea.chainId])
          assert.deepStrictEqual(delegated, [true, true])
        }),
      { meta: { cases: ["N23"] } }
    )

    it.effect(
      "approves the token of a Basename and a Linea name on their L2, and refuses a Basenames subname",
      () =>
        Effect.gen(function*() {
          const { l2, layer } = yield* signing(accounts.alice)
          const names = yield* Effect.all([
            l2.base.l2Fixtures.byId("namespaces.basenames.active"),
            l2.linea.l2Fixtures.byId("namespaces.linea.active")
          ])
          const subname = yield* l2.base.l2Fixtures.byId("namespaces.basenames.subname")

          yield* Effect.forEach(
            names,
            ({ name }) => Write.send(Approval.setToken({ name, to: accounts.bob.address }))
          ).pipe(Effect.provide(layer))
          const approved = yield* Effect.forEach(names, ({ name }) => Approval.getToken({ name })).pipe(
            Effect.provide(layer)
          )
          const noToken = yield* Effect.flip(Approval.getToken({ name: subname.name })).pipe(Effect.provide(layer))

          assert.deepStrictEqual(approved, [accounts.bob.address, accounts.bob.address])
          assert.strictEqual(noToken.reason._tag, "UnsupportedProtocol")
        })
    )

    it.effect(
      "refuses a token approval on a Linea name that burned cannotApprove, before signing",
      () =>
        Effect.gen(function*() {
          const { l2, layer } = yield* signing(accounts.alice)
          const fixture = yield* l2.linea.l2Fixtures.byId("namespaces.linea.cannot-approve")

          const refused = yield* Effect.flip(Write.prepare(Approval.setToken({ name: fixture.name, to: null }))).pipe(
            Effect.provide(layer)
          )
          const kept = yield* Approval.getToken({ name: fixture.name }).pipe(Effect.provide(layer))

          assert.strictEqual(refused.reason._tag, "FuseBurned")
          assert.strictEqual(kept, factAddress(fixture.facts, "approved"))
        }),
      { meta: { cases: ["N24"] } }
    )

    it.effect(
      "approves an operator on the contract that holds a Linea name",
      () =>
        Effect.gen(function*() {
          const { l2, layer } = yield* signing(accounts.alice)
          const { name } = yield* l2.linea.l2Fixtures.byId("namespaces.linea.active")
          const query = { name, owner: accounts.alice.address, operator: accounts.operator.address }

          const before = yield* Approval.getOperator(query).pipe(Effect.provide(layer))
          const plan = yield* Write.prepare(
            Approval.setOperator({ name, operator: accounts.operator.address, approved: true })
          ).pipe(Effect.provide(layer))
          yield* Write.send(plan).pipe(Effect.provide(layer))
          const after = yield* Approval.getOperator(query).pipe(Effect.provide(layer))

          assert.strictEqual(plan.chainId, l2.linea.chainId)
          assert.deepStrictEqual([before, after], [false, true])
        }),
      { meta: { cases: ["M:D4"] } }
    )
  })
})
