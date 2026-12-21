import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Hca, Name, Plan, Records, Registration, Subname, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { Mainnet } from "../../devnet/index.ts"
import { registrant } from "../registration/registration.test-utils.ts"
import { signerOn } from "./writes.test-utils.ts"

const duration = Registration.years(1)

DevnetTest.layer(Mainnet, { isolate: true })("Plan.preview on the Mainnet devnet", (it) => {
  it.effect(
    "shows the records a Records.set plan changes, without sending it",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("records.v1")
        const read = Records.get({ name, texts: ["url"], addresses: ["eth"] })

        const { before, preview } = yield* Effect.gen(function*() {
          const before = yield* read
          const plan = yield* Write.prepare(
            Records.set({ name, texts: { url: "https://preview.example" }, addresses: { eth: accounts.carol.address } })
          )
          const preview = yield* Plan.preview({ plan })

          return { before, preview }
        }).pipe(Effect.provide(layer))
        const unchanged = yield* read.pipe(Effect.provide(layer))

        assert.deepStrictEqual(preview.changes, [
          { field: "text", name, key: "url", before: before.texts.url, after: "https://preview.example" },
          { field: "address", name, coinType: 60n, before: before.addresses.eth, after: accounts.carol.address }
        ])
        assert.deepStrictEqual(preview.offchain, [])
        assert.deepStrictEqual(unchanged, before)
      })
  )

  it.effect(
    "shows an ENSv2 transfer's new owner and the roles that move with the token",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.registered")

        const preview = yield* Write.prepare(Name.transfer({ name, to: accounts.bob.address })).pipe(
          Effect.flatMap((plan) => Plan.preview({ plan })),
          Effect.provide(layer)
        )
        const owner = preview.changes.find((change) => change.field === "owner")
        const roles = preview.changes.flatMap((change) => change.field === "roles" ? [change] : [])

        assert.deepStrictEqual(owner, {
          field: "owner",
          name,
          before: accounts.alice.address,
          after: accounts.bob.address
        })
        assert.isTrue(roles.some((change) => change.account === accounts.bob.address && change.before.length === 0))
        assert.isTrue(roles.some((change) => change.account === accounts.alice.address && change.after.length === 0))
      })
  )

  it.effect(
    "shows a new subname's owner, resolver and records",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { facts } = yield* l1.fixtures.byId("v1.subname")
        const name = `preview.${String(facts["parent"])}`

        const preview = yield* Write.prepare(
          Subname.create({ name, records: { texts: { url: "https://sub.example" } } })
        ).pipe(Effect.flatMap((plan) => Plan.preview({ plan })), Effect.provide(layer))
        const fields = new Map(preview.changes.map((change) => [change.field, change]))

        assert.deepInclude(fields.get("status"), { before: "available", after: "registered" })
        assert.deepInclude(fields.get("owner"), { before: null, after: accounts.alice.address })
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
        const alice = yield* signerOn(accounts.alice)
        const bob = yield* signerOn(accounts.bob)
        const { name, facts } = yield* alice.l1.fixtures.byId("records.v1")
        // Alice makes Bob's HCA an operator on her PublicResolver: only the HCA, not Bob, may write the records.
        const hca = yield* Hca.predictAddress().pipe(Effect.provide(bob.layer))
        yield* alice.l1.send({
          account: accounts.alice,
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
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("records.v1")
        const plan = yield* Write.prepare(Records.set({ name, texts: { url: "https://x.example" } })).pipe(
          Effect.provide(layer)
        )

        const { error, simulation } = yield* Effect.all({
          error: Effect.flip(Plan.preview({ plan, account: accounts.carol.address })),
          simulation: Write.simulate(plan, { account: accounts.carol.address })
        }).pipe(Effect.provide(layer))
        const expected = simulation.steps[0]?.error
        console.log(
          "DBG",
          JSON.stringify(simulation.steps),
          plan.steps.map((s) => s.id),
          error.message,
          error.contract,
          error.step,
          plan.calls
        )

        assert.deepInclude(error, { _tag: "ChainError", contract: expected?.contract, step: "records" })
        assert.strictEqual(error.code, expected?.code)
      })
  )
})
