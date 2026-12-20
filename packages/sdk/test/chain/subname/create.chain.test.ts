import { assert } from "@effect/vitest"
import { Abis, Fuses } from "@ensforge/contracts"
import { Name, Records, Subname, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, getAddress, labelhash, maxUint64, namehash, zeroAddress } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { subnameSigner, v1Record } from "./subname.test-utils.ts"

const url = { texts: { url: "https://sub.example" } }

DevnetTest.layer(Mainnet)("Subname.create on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "creates an ENSv1 subname with records on its own resolver under an unwrapped parent",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { facts } = yield* l1.fixtures.byId("v1.subname")
          const name = `new.${String(facts["parent"])}`

          const { plan } = yield* Write.send(Subname.create({ name, records: url })).pipe(Effect.provide(layer))
          const state = yield* Name.get({ name }).pipe(Effect.provide(layer))
          const text = yield* Records.getText({ name, key: "url" }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(plan.deploys.map((deploy) => deploy.contract), ["resolver"])
          assert.strictEqual(state.owner, accounts.alice.address)
          assert.strictEqual(state.resolver, plan.deploys[0]?.address)
          assert.strictEqual(text, "https://sub.example")
        }),
      { meta: { cases: ["M:A4", "H24"] } }
    )

    it.effect(
      "creates emancipated and locked subnames under a locked wrapped parent",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { name: parent } = yield* l1.fixtures.byId("v1.wrapped.locked")
          const name = `fresh.${parent}`

          yield* Write.send(
            Subname.create({
              name,
              owner: accounts.bob.address,
              resolver: null,
              fuses: ["parentCannotControl", "cannotUnwrap"]
            })
          ).pipe(Effect.provide(layer))
          const record = yield* v1Record(name)
          const parentRecord = yield* v1Record(parent)

          assert.strictEqual(record.wrapper.owner, accounts.bob.address)
          assert.strictEqual(
            record.wrapper.fuses,
            Fuses.nameWrapper.parentCannotControl | Fuses.nameWrapper.cannotUnwrap
          )
          assert.strictEqual(record.wrapper.expiry, parentRecord.wrapper.expiry)
        }),
      { meta: { cases: ["M:A8"] } }
    )

    it.effect(
      "refuses impossible fuse transitions before signing",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { name: unlocked } = yield* l1.fixtures.byId("v1.wrapped")
          const { name: locked } = yield* l1.fixtures.byId("v1.wrapped.locked")
          const refusal = (options: Subname.create.Options) =>
            Effect.flip(Write.prepare(Subname.create(options))).pipe(
              Effect.map((error) => error.reason._tag),
              Effect.provide(layer)
            )

          const unlockedParent = yield* refusal({
            name: `pcc.${unlocked}`,
            resolver: null,
            fuses: ["parentCannotControl"]
          })
          const withoutPcc = yield* refusal({ name: `cu.${locked}`, resolver: null, fuses: ["cannotUnwrap"] })
          const created = yield* Write.send(Subname.create({ name: `plain.${unlocked}`, resolver: null }))
            .pipe(Effect.provide(layer), Effect.as("created"))

          assert.deepStrictEqual([unlockedParent, withoutPcc, created], ["NameNotLocked", "InvalidFuses", "created"])
        }),
      { meta: { cases: ["W02", "M:A7"] } }
    )

    it.effect(
      "creates a subname with records for another owner, then hands it over and burns its fuses",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { name: parent } = yield* l1.fixtures.byId("v1.wrapped.locked")
          const name = `handed.${parent}`
          const resolver = l1.ensV1.publicResolver.address

          const { plan } = yield* Write.send(
            Subname.create({
              name,
              owner: accounts.carol.address,
              resolver,
              records: url,
              fuses: ["parentCannotControl", "cannotUnwrap", "cannotTransfer"]
            })
          ).pipe(Effect.provide(layer))
          const record = yield* v1Record(name)
          const text = yield* Records.getText({ name, key: "url" }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(plan.steps.map((step) => step.id), ["create", "records", "handover"])
          assert.strictEqual(record.wrapper.owner, accounts.carol.address)
          assert.strictEqual(
            record.wrapper.fuses,
            Fuses.nameWrapper.parentCannotControl | Fuses.nameWrapper.cannotUnwrap | Fuses.nameWrapper.cannotTransfer
          )
          assert.strictEqual(text, "https://sub.example")
        }),
      { meta: { cases: ["O10"] } }
    )

    it.effect(
      "upserts an existing ENSv1 subname keeping its owner, and refuses a create over it",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v1.wrapped.sub")

          const taken = yield* Effect.flip(Write.prepare(Subname.create({ name, resolver: null })))
            .pipe(Effect.provide(layer))
          yield* Write.send(Subname.create({ name, resolver: null, upsert: true })).pipe(Effect.provide(layer))
          const record = yield* v1Record(name)

          assert.strictEqual(taken.reason._tag, "NameNotAvailable")
          assert.strictEqual(record.wrapper.owner, accounts.bob.address)
          assert.strictEqual(record.resolver, zeroAddress)
        }),
      { meta: { cases: ["M:A9"] } }
    )

    it.effect(
      "refuses recreating an emancipated subname its holder unwrapped until its expiry, with the date",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { name, facts } = yield* l1.fixtures.byId("v1.wrapped.sub.emancipated")
          yield* l1.send({
            account: accounts.bob,
            to: l1.ensV1.nameWrapper.address,
            data: encodeFunctionData({
              abi: Abis.v1.nameWrapper,
              functionName: "unwrap",
              args: [namehash(String(facts["parent"])), labelhash("emancipated"), accounts.bob.address]
            })
          })
          yield* l1.send({
            account: accounts.bob,
            to: l1.ensV1.registry.address,
            data: encodeFunctionData({
              abi: Abis.v1.ensRegistry,
              functionName: "setOwner",
              args: [namehash(name), zeroAddress]
            })
          })

          const refused = yield* Effect.flip(Write.prepare(Subname.create({ name, resolver: null })))
            .pipe(Effect.provide(layer))

          assert.strictEqual(refused.reason._tag, "FuseBurned")
          assert.match(refused.message, /until \d{4}-\d\d-\d\d/u)
        }),
      { meta: { cases: ["W05", "W04"] } }
    )

    it.effect(
      "deploys, attaches and fills a subregistry for an ENSv2 parent without one, at depth 2 and 3",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { name: parent } = yield* l1.fixtures.byId("v2.registered")

          const first = yield* Write.send(Subname.create({ name: `a.${parent}`, records: url }))
            .pipe(Effect.provide(layer))
          const second = yield* Write.send(Subname.create({ name: `b.a.${parent}`, resolver: null }))
            .pipe(Effect.provide(layer))
          const [child, grandchild] = yield* Effect.forEach([`a.${parent}`, `b.a.${parent}`], (name) =>
            Name.get({ name }).pipe(Effect.provide(layer)))
          const text = yield* Records.getText({ name: `a.${parent}`, key: "url" }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(
            first.plan.deploys.map((deploy) =>
              deploy.contract
            ),
            ["registry", "resolver"]
          )
          assert.deepStrictEqual(second.plan.deploys.map((deploy) => deploy.contract), ["registry"])
          assert.isDefined(first.plan.steps.find((step) => step.preconditions !== undefined))
          assert.deepInclude(child, { kind: "v2-native", owner: accounts.alice.address, expiry: null })
          assert.strictEqual(grandchild?.owner, accounts.alice.address)
          assert.strictEqual(text, "https://sub.example")
        }),
      { meta: { cases: ["M:A18", "H24", "G05"] } }
    )

    it.effect(
      "refuses an ENSv2 upsert that changes the owner",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v2.subnames")

          const refused = yield* Effect.flip(
            Write.prepare(Subname.create({ name, owner: accounts.carol.address, upsert: true }))
          ).pipe(Effect.provide(layer))

          assert.strictEqual(refused.reason._tag, "UnsupportedProtocol")
        }),
      { meta: { cases: ["M:A18"] } }
    )

    it.effect(
      "refuses a subname known only by its hash",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { name: parent } = yield* l1.fixtures.byId("v1.wrapped.locked")

          const refused = yield* Effect.flip(
            Write.prepare(Subname.create({ name: `[${labelhash("hidden").slice(2)}].${parent}` }))
          ).pipe(Effect.provide(layer))

          assert.strictEqual(refused.reason._tag, "InvalidName")
        }),
      { meta: { cases: ["H11"] } }
    )

    it.effect(
      "creates an abandoned emancipated subname afresh where the parent's WrapperRegistry allows it",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { facts } = yield* l1.fixtures.byId("subname.abandoned")
          const name = String(facts["child"])

          // The devnet runs mainnet's WrapperRegistry, from before contracts-v2 v2.0.2 (`b3f3a9c`): it counts only
          // emancipated children with a registry owner as migratable. A v2.0.2 one answers the ENSv1 bridge as the
          // child's resolver until its NameWrapper expiry, which ensforge reads as not available.
          const before = yield* Name.get({ name }).pipe(Effect.provide(layer))
          yield* Write.send(Subname.create({ name, owner: accounts.carol.address, resolver: null }))
            .pipe(Effect.provide(layer))
          const created = yield* Name.get({ name }).pipe(Effect.provide(layer))

          assert.isTrue(before.available)
          assert.deepInclude(created, { kind: "v2-native", owner: accounts.carol.address, expiry: null })
        }),
      { meta: { cases: ["O29"] } }
    )

    it.effect("refuses an emancipated subname still on ENSv1 under a migrated locked parent", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(accounts.alice)
        const { facts } = yield* l1.fixtures.byId("migration.locked")
        const name = String(facts["child"])
        const { subregistry } = yield* Name.get({ name: String(facts["name"]) }).pipe(Effect.provide(layer))

        const taken = yield* Effect.flip(Write.prepare(Subname.create({ name, resolver: null })))
          .pipe(Effect.provide(layer))
        const reverted = yield* Effect.flip(
          Write.send(Write.fromCalls({
            operation: "Test.register",
            calls: [{
              to: getAddress(subregistry ?? zeroAddress),
              data: encodeFunctionData({
                abi: Abis.v2.userRegistry,
                functionName: "register",
                args: ["child", accounts.carol.address, zeroAddress, zeroAddress, 0n, maxUint64]
              })
            }]
          }))
        ).pipe(Effect.provide(layer))

        assert.strictEqual(taken.reason._tag, "NameNotAvailable")
        assert.strictEqual(reverted.reason._tag, "NameRequiresMigration")
      }))
  })
})
