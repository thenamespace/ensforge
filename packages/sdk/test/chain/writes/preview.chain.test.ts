import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Approval, Hca, Name, Plan, Records, Registration, Subname, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, namehash } from "viem"

import { registrant } from "../registration/registration.test-utils.ts"
import { signerOn } from "./writes.test-utils.ts"

const duration = Registration.years(1)

DevnetTest.layer(Mainnet, { isolate: true })("Plan.preview on the Mainnet devnet", (it) => {
  it.effect(
    "shows the records a Records.set plan changes, without sending it",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("records.v1")
        const read = Records.get({ name, texts: ["url"], addresses: ["eth"] })

        const { before, preview } = yield* Effect.gen(function*() {
          const before = yield* read
          const plan = yield* Write.prepare(
            Records.set({ name, texts: { url: "https://preview.example" }, addresses: { eth: Accounts.carol.address } })
          )
          const preview = yield* Plan.preview({ plan })

          return { before, preview }
        }).pipe(Effect.provide(layer))
        const unchanged = yield* read.pipe(Effect.provide(layer))

        assert.deepStrictEqual(preview.changes, [
          { field: "text", name, key: "url", before: before.texts.url, after: "https://preview.example" },
          { field: "address", name, coinType: 60n, before: before.addresses.eth, after: Accounts.carol.address }
        ])
        assert.deepStrictEqual(preview.offchain, [])
        assert.deepStrictEqual(unchanged, before)
      })
  )

  it.effect("shows that every record of an ENSv2 name goes, when the plan clears them", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.bob)
      const { name } = yield* l1.fixtures.byId("records.v2")

      const cleared = { field: "recordsCleared" as const, name }
      const { all, one } = yield* Effect.all({
        all: Write.prepare(Records.set({ name, clear: true, texts: { url: "https://preview.example" } })),
        one: Write.prepare(Records.set({ name, texts: { url: "https://preview.example" } }))
      }).pipe(
        Effect.flatMap(({ all, one }) =>
          Effect.all({ all: Plan.preview({ plan: all }), one: Plan.preview({ plan: one }) })
        ),
        Effect.provide(layer)
      )

      assert.deepInclude(all.changes, cleared)
      assert.notDeepInclude(one.changes, cleared)
    }))

  it.effect("plans and previews against the latest block for a client that reads older ones", () =>
    Effect.gen(function*() {
      // Anvil finalizes every block at once. "earliest" is its one tag behind the latest block, and reads there fail.
      const { l1, layer } = yield* signerOn(Accounts.alice, { blockTag: "earliest" })
      const { name } = yield* l1.fixtures.byId("records.v1")
      const other = yield* l1.fixtures.byId("resolver.2020")
      const resolver = yield* Name.get({ name: other.name, blockTag: "latest" }).pipe(
        Effect.map((state) => state.resolver),
        Effect.provide(layer)
      )
      yield* l1.send({
        account: Accounts.alice,
        to: l1.ensV1.registry.address,
        data: encodeFunctionData({
          abi: Abis.v1.ensRegistry,
          functionName: "setResolver",
          args: [namehash(name), resolver!]
        })
      })

      const { changes, plan } = yield* Write.prepare(Records.set({ name, texts: { url: "https://new.example" } })).pipe(
        Effect.flatMap((plan) => Plan.preview({ plan })),
        Effect.provide(layer)
      )

      assert.deepStrictEqual(plan.calls.map((call) => call.to), [resolver])
      assert.deepStrictEqual(changes, [
        { field: "text", name, key: "url", before: null, after: "https://new.example" }
      ])
    }))

  it.effect(
    "shows an ENSv2 transfer's new owner and the roles that move with the token",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.registered")

        const preview = yield* Write.prepare(Name.transfer({ name, to: Accounts.bob.address })).pipe(
          Effect.flatMap((plan) => Plan.preview({ plan })),
          Effect.provide(layer)
        )
        const owner = preview.changes.find((change) => change.field === "owner")
        const roles = preview.changes.flatMap((change) => change.field === "roles" ? [change] : [])

        assert.deepStrictEqual(owner, {
          field: "owner",
          name,
          before: Accounts.alice.address,
          after: Accounts.bob.address
        })
        assert.isTrue(roles.some((change) => change.account === Accounts.bob.address && change.before.length === 0))
        assert.isTrue(roles.some((change) => change.account === Accounts.alice.address && change.after.length === 0))
      })
  )

  it.effect(
    "shows an unwrapped ENSv1 name's token approval and its registrant's new operator",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v1.unwrapped.manager")

        const preview = yield* Effect.all([
          Write.prepare(Approval.setToken({ name, to: Accounts.carol.address })),
          Write.prepare(Approval.setOperator({ name, operator: Accounts.carol.address, approved: true }))
        ]).pipe(
          Effect.flatMap((plans) => Effect.fromResult(Plan.merge(plans))),
          Effect.flatMap((plan) => Plan.preview({ plan })),
          Effect.provide(layer)
        )

        assert.deepStrictEqual(preview.changes, [
          { field: "tokenApproval", name, before: null, after: Accounts.carol.address },
          {
            field: "operator",
            contract: "registrar",
            owner: Accounts.alice.address,
            operator: Accounts.carol.address,
            before: false,
            after: true
          }
        ])
      }),
    { meta: { cases: ["O35"] } }
  )

  it.effect(
    "shows a wrapped name's new holder and the token approval its transfer clears",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name, facts } = yield* l1.fixtures.byId("v1.wrapped.approved")

        const preview = yield* Write.prepare(Name.transfer({ name, to: Accounts.bob.address })).pipe(
          Effect.flatMap((plan) => Plan.preview({ plan })),
          Effect.provide(layer)
        )

        assert.deepStrictEqual(preview.changes, [
          { field: "owner", name, before: Accounts.alice.address, after: Accounts.bob.address },
          { field: "tokenApproval", name, before: factAddress(facts, "approved"), after: null }
        ])
      }),
    { meta: { cases: ["O36"] } }
  )

  it.effect(
    "shows a resolver delegate the plan approves for the owner's records",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("records.v1")
        const { resolver } = yield* Name.get({ name }).pipe(Effect.provide(layer))
        assert.isNotNull(resolver)

        const preview = yield* Write.prepare(
          Approval.setDelegate({ name, delegate: Accounts.bob.address, approved: true })
        ).pipe(
          Effect.flatMap((plan) => Plan.preview({ plan })),
          Effect.provide(layer)
        )

        assert.deepStrictEqual(preview.changes, [{
          field: "delegate",
          name,
          resolver,
          owner: Accounts.alice.address,
          delegate: Accounts.bob.address,
          before: false,
          after: true
        }])
      }),
    { meta: { cases: ["A02"] } }
  )

  it.effect(
    "shows a new subname's owner, resolver and records",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { facts } = yield* l1.fixtures.byId("v1.subname")
        const name = `preview.${String(facts["parent"])}`

        const preview = yield* Write.prepare(
          Subname.create({ name, records: { texts: { url: "https://sub.example" } } })
        ).pipe(Effect.flatMap((plan) => Plan.preview({ plan })), Effect.provide(layer))
        const fields = new Map(preview.changes.map((change) => [change.field, change]))

        assert.deepInclude(fields.get("status"), { before: "available", after: "registered" })
        assert.deepInclude(fields.get("owner"), { before: null, after: Accounts.alice.address })
        assert.deepInclude(fields.get("resolver"), { before: null, after: preview.plan.deploys[0]?.address })
        assert.deepInclude(fields.get("text"), { key: "url", before: null, after: "https://sub.example" })
      })
  )

  it.effect(
    "shows a renewal's new expiry",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* registrant()
        const { name } = yield* l1.fixtures.byId("v2.grace")

        const { expiry, preview } = yield* Effect.gen(function*() {
          const { expiry } = yield* Name.get({ name })
          const plan = yield* Write.prepare(Registration.renew({ names: name, duration }))

          return { expiry, preview: yield* Plan.preview({ plan }) }
        }).pipe(Effect.provide(layer))

        assert.deepInclude(preview.changes.find((change) => change.field === "expiry"), {
          before: expiry,
          after: (expiry ?? 0n) + duration
        })
        assert.deepInclude(preview.changes.find((change) => change.field === "status"), {
          before: "grace",
          after: "registered"
        })
      })
  )

  it.effect(
    "simulates a registration's reveal after its commitment's wait",
    () =>
      Effect.gen(function*() {
        const { layer, signer } = yield* registrant()
        const name = "previewed.eth"

        const preview = yield* Write.prepare(Registration.register({ names: name, duration })).pipe(
          Effect.flatMap((plan) => Plan.preview({ plan })),
          Effect.provide(layer)
        )
        const fields = new Map(preview.changes.map((change) => [change.field, change]))

        assert.isTrue(preview.plan.steps.some((step) => step.waitFor !== undefined))
        assert.deepInclude(fields.get("status"), { before: "available", after: "registered" })
        assert.deepInclude(fields.get("owner"), { before: null, after: signer.address })
      }),
    { meta: { cases: ["T17"] } }
  )

  it.effect(
    "simulates a plan routed through an HCA as the HCA, after the signer deploys it",
    () =>
      Effect.gen(function*() {
        const alice = yield* signerOn(Accounts.alice)
        const bob = yield* signerOn(Accounts.bob)
        const { name, facts } = yield* alice.l1.fixtures.byId("records.v1")
        // Alice makes Bob's HCA an operator on her PublicResolver: only the HCA, not Bob, may write the records.
        const hca = yield* Hca.predictAddress().pipe(Effect.provide(bob.layer))
        yield* alice.l1.send({
          account: Accounts.alice,
          to: factAddress(facts, "resolver"),
          data: encodeFunctionData({
            abi: Abis.v1.publicResolver,
            functionName: "setApprovalForAll",
            args: [hca, true]
          })
        })

        const preview = yield* Write.prepare(Records.set({ name, texts: { url: "https://hca.example" } }), {
          via: Hca.route()
        }).pipe(Effect.flatMap((plan) => Plan.preview({ plan })), Effect.provide(bob.layer))

        assert.strictEqual(preview.plan.account, hca)
        assert.deepInclude(preview.changes.find((change) => change.field === "text"), { after: "https://hca.example" })
      }),
    { meta: { cases: ["Z08"] } }
  )

  it.effect(
    "fails with the revert of a plan that would fail",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("records.v1")
        const plan = yield* Write.prepare(Records.set({ name, texts: { url: "https://x.example" } })).pipe(
          Effect.provide(layer)
        )

        const { error, simulation } = yield* Effect.all({
          error: Effect.flip(Plan.preview({ plan, account: Accounts.carol.address })),
          simulation: Write.simulate(plan, { account: Accounts.carol.address })
        }).pipe(Effect.provide(layer))
        const expected = simulation.steps[0]?.error

        assert.deepInclude(error, { _tag: "ChainError", contract: expected?.contract, step: "records" })
        assert.strictEqual(error.code, expected?.code)
      })
  )
})
