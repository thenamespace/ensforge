import { assert } from "@effect/vitest"
import { Abis, Fuses } from "@ensforge/contracts"
import { Hca, Name, Permission, Plan, Records, Registry, Resolver, Subname, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, getAddress, labelhash, maxUint64, namehash, zeroAddress } from "viem"

import { subnameSigner, v1Record } from "./subname.test-utils.ts"

const url = { texts: { url: "https://sub.example" } }

DevnetTest.layer(Mainnet, { isolate: true })("Subname.create on the Mainnet devnet", (it) => {
  it.effect(
    "creates an ENSv1 subname with records on its own resolver under an unwrapped parent",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
        const { facts } = yield* l1.fixtures.byId("v1.subname")
        const name = `new.${String(facts["parent"])}`

        const { plan } = yield* Write.send(Subname.create({ name, records: url })).pipe(Effect.provide(layer))
        const state = yield* Name.get({ name }).pipe(Effect.provide(layer))
        const text = yield* Records.getText({ name, key: "url" }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(plan.deploys.map((deploy) => deploy.contract), ["resolver"])
        assert.strictEqual(state.owner, Accounts.alice.address)
        assert.strictEqual(state.resolver, plan.deploys[0]?.address)
        assert.strictEqual(text, "https://sub.example")
      }),
    { meta: { cases: ["M:A4", "H24"] } }
  )

  it.effect(
    "creates emancipated and locked subnames under a locked wrapped parent",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
        const { name: parent } = yield* l1.fixtures.byId("v1.wrapped.locked")
        const name = `fresh.${parent}`

        yield* Write.send(
          Subname.create({
            name,
            owner: Accounts.bob.address,
            resolver: null,
            fuses: ["parentCannotControl", "cannotUnwrap"]
          })
        ).pipe(Effect.provide(layer))
        const record = yield* v1Record(name)
        const parentRecord = yield* v1Record(parent)

        assert.strictEqual(record.wrapper.owner, Accounts.bob.address)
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
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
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
        const withoutCu = yield* refusal({
          name: `ct.${locked}`,
          resolver: null,
          fuses: ["parentCannotControl", "cannotTransfer"]
        })
        const created = yield* Write.send(Subname.create({ name: `plain.${unlocked}`, resolver: null }))
          .pipe(Effect.provide(layer), Effect.as("created"))

        assert.deepStrictEqual([unlockedParent, withoutPcc, withoutCu, created], [
          "NameNotLocked",
          "InvalidFuses",
          "InvalidFuses",
          "created"
        ])
      }),
    { meta: { cases: ["W02", "M:A7"] } }
  )

  it.effect(
    "creates a subname with records for another owner, then hands it over and burns its fuses",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
        const { name: parent } = yield* l1.fixtures.byId("v1.wrapped.locked")
        const name = `handed.${parent}`
        const resolver = l1.ensV1.publicResolver.address

        const { plan } = yield* Write.send(
          Subname.create({
            name,
            owner: Accounts.carol.address,
            resolver,
            records: url,
            fuses: ["parentCannotControl", "cannotUnwrap", "cannotTransfer"]
          })
        ).pipe(Effect.provide(layer))
        const record = yield* v1Record(name)
        const text = yield* Records.getText({ name, key: "url" }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(plan.steps.map((step) => step.id), ["create", "records", "handover"])
        assert.strictEqual(record.wrapper.owner, Accounts.carol.address)
        assert.strictEqual(
          record.wrapper.fuses,
          Fuses.nameWrapper.parentCannotControl | Fuses.nameWrapper.cannotUnwrap | Fuses.nameWrapper.cannotTransfer
        )
        assert.strictEqual(text, "https://sub.example")
      }),
    { meta: { cases: ["O10"] } }
  )

  it.effect(
    "refuses recreating an emancipated subname its holder unwrapped until its expiry, with the date",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
        const { name, facts } = yield* l1.fixtures.byId("v1.wrapped.sub.emancipated")
        yield* l1.send({
          account: Accounts.bob,
          to: l1.ensV1.nameWrapper.address,
          data: encodeFunctionData({
            abi: Abis.v1.nameWrapper,
            functionName: "unwrap",
            args: [namehash(String(facts["parent"])), labelhash("emancipated"), Accounts.bob.address]
          })
        })
        yield* l1.send({
          account: Accounts.bob,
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

  it.effect("refuses records on an existing resolver when an HCA creates the wrapped subname, which it cannot hold", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* subnameSigner(Accounts.alice)
      const { name: parent } = yield* l1.fixtures.byId("v1.wrapped")
      const hca = yield* Hca.predictAddress().pipe(Effect.provide(layer))
      yield* l1.send({
        account: Accounts.alice,
        to: l1.ensV1.nameWrapper.address,
        data: encodeFunctionData({ abi: Abis.v1.nameWrapper, functionName: "setApprovalForAll", args: [hca, true] })
      })
      const name = `routed.${parent}`
      const resolver = l1.ensV1.publicResolver.address

      const refused = yield* Effect.flip(
        Write.prepare(Subname.create({ name, resolver, records: url }), { via: Hca.route() })
      ).pipe(Effect.provide(layer))
      yield* Write.send(Subname.create({ name, resolver }), { via: Hca.route() }).pipe(Effect.provide(layer))
      const record = yield* v1Record(name)

      assert.deepInclude(refused.reason, { _tag: "InvalidArgument", argument: "records" })
      assert.strictEqual(record.wrapper.owner, Accounts.alice.address)
    }))

  it.effect(
    "deploys, attaches and fills a subregistry for an ENSv2 parent without one, at depth 2 and 3",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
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
        assert.deepInclude(child, { kind: "v2-native", owner: Accounts.alice.address, expiry: null })
        assert.strictEqual(grandchild?.owner, Accounts.alice.address)
        assert.strictEqual(text, "https://sub.example")
      }),
    { meta: { cases: ["M:A18", "H24", "G05"] } }
  )

  for (
    const { atomic, sends } of [
      { atomic: true, sends: ["wallet_sendCalls"] },
      { atomic: false, sends: Array.from({ length: 8 }, () => "eth_sendTransaction") }
    ]
  ) {
    it.effect(
      `creates subnames sent together in the one registry the first deploys, on a wallet ${
        atomic ? "with" : "without"
      } atomic bundles`,
      () =>
        Effect.gen(function*() {
          const { l1, layer, wallet } = yield* subnameSigner(Accounts.alice, { atomic })
          const { name: parent } = yield* l1.fixtures.byId("v2.registered")
          const { value: { resolver } } = yield* Write.send(Resolver.deploy()).pipe(Effect.provide(layer))
          yield* Write.send(Resolver.set({ name: parent, resolver })).pipe(Effect.provide(layer))
          const before = wallet.requests.length

          const { plan } = yield* Write.send([
            Subname.create({
              name: `pay.${parent}`,
              resolver: "parent",
              records: { addresses: { eth: Accounts.user.address } }
            }),
            Subname.create({ name: `bob.${parent}`, owner: Accounts.bob.address }),
            Permission.setRecordAccess({
              name: parent,
              grantee: Accounts.carol.address,
              records: { addresses: ["btc"] }
            })
          ]).pipe(Effect.provide(layer))
          const { pay, bob, address, holder } = yield* Effect.all({
            pay: Name.get({ name: `pay.${parent}` }),
            bob: Name.get({ name: `bob.${parent}` }),
            address: Records.getAddress({ name: `pay.${parent}` }),
            holder: Name.get({ name: parent })
          }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(plan.deploys.map((deploy) => deploy.contract), ["registry", "resolver"])
          assert.deepStrictEqual(
            wallet.requests.slice(before).filter((method) =>
              method === "eth_sendTransaction" || method === "wallet_sendCalls"
            ),
            sends
          )
          assert.strictEqual(holder.subregistry, plan.deploys[0]?.address)
          assert.deepInclude(pay, { owner: Accounts.alice.address, registry: holder.subregistry })
          assert.deepInclude(bob, { owner: Accounts.bob.address, registry: holder.subregistry })
          assert.strictEqual(address, Accounts.user.address)
        })
    )
  }

  it.effect("creates emancipated subnames together, and refuses to emancipate a registry deployed without it", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* subnameSigner(Accounts.alice)
      const { name: parent } = yield* l1.fixtures.byId("v2.registered")
      const create = (label: string, emancipate?: boolean) =>
        Subname.create({ name: `${label}.${parent}`, resolver: null, emancipate })

      const refused = yield* Effect.flip(Write.prepare([create("a"), create("b", true)])).pipe(Effect.provide(layer))
      yield* Write.send([create("a", true), create("b", true)]).pipe(Effect.provide(layer))
      const states = yield* Effect.forEach(["a", "b"], (label) => Name.get({ name: `${label}.${parent}` })).pipe(
        Effect.provide(layer)
      )

      assert.strictEqual(refused.reason._tag, "InvalidArgument")
      assert.deepStrictEqual(states.map((state) => state.owner), [Accounts.alice.address, Accounts.alice.address])
      assert.strictEqual(states[0]?.registry, states[1]?.registry)
    }))

  it.effect("creates a subname in the registry an earlier write of the same send attaches", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* subnameSigner(Accounts.alice)
      const { name: parent } = yield* l1.fixtures.byId("v2.registered")
      const { value: { registry } } = yield* Write.send(Registry.deploy()).pipe(Effect.provide(layer))

      yield* Write.send([
        Registry.attach({ name: parent, registry }),
        Subname.create({ name: `a.${parent}`, resolver: null })
      ]).pipe(Effect.provide(layer))
      const state = yield* Name.get({ name: `a.${parent}` }).pipe(Effect.provide(layer))

      assert.deepInclude(state, { owner: Accounts.alice.address, registry })
    }))

  it.effect("refuses to merge plans prepared apart that would each attach a registry to the parent", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* subnameSigner(Accounts.alice)
      const { name: parent } = yield* l1.fixtures.byId("v2.registered")
      const prepare = (label: string) => Write.prepare(Subname.create({ name: `${label}.${parent}`, resolver: null }))

      const plans = yield* Effect.all([prepare("a"), prepare("b")]).pipe(Effect.provide(layer))
      const error = yield* Effect.flip(Effect.fromResult(Plan.merge(plans)))

      assert.strictEqual(error.reason._tag, "PlanStale")
    }))

  it.effect("refuses to replace a registry an earlier write of the same send adds a subname to", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* subnameSigner(Accounts.alice)
      const { name: parent } = yield* l1.fixtures.byId("v2.registered")
      yield* Write.send(Subname.create({ name: `a.${parent}`, resolver: null })).pipe(Effect.provide(layer))

      const error = yield* Effect.flip(
        Write.prepare([Subname.create({ name: `b.${parent}`, resolver: null }), Registry.replace({ name: parent })])
      ).pipe(Effect.provide(layer))

      assert.strictEqual(error.reason._tag, "PlanStale")
    }))

  it.effect(
    "refuses a subname known only by its hash, and a label too long for the NameWrapper",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
        const { name: parent } = yield* l1.fixtures.byId("v1.wrapped.locked")
        const refusal = (name: string) =>
          Effect.flip(Write.prepare(Subname.create({ name, resolver: null }))).pipe(
            Effect.map((error) => error.reason._tag),
            Effect.provide(layer)
          )

        const hashed = yield* refusal(`[${labelhash("hidden").slice(2)}].${parent}`)
        const long = yield* refusal(`${"a".repeat(256)}.${parent}`)

        assert.deepStrictEqual([hashed, long], ["InvalidName", "InvalidName"])
      }),
    { meta: { cases: ["H11", "W41"] } }
  )

  it.effect(
    "creates an abandoned emancipated subname afresh under mainnet's WrapperRegistry, from before v2.0.2",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
        const { facts } = yield* l1.fixtures.byId("subname.abandoned")
        const name = String(facts["child"])

        // The devnet runs mainnet's WrapperRegistry, from before contracts-v2 v2.0.2 (`b3f3a9c`): it counts only
        // emancipated children with a registry owner as migratable. The Sepolia devnet runs v2.0.2's
        // (`create.sepolia.chain.test.ts`).
        const before = yield* Name.get({ name }).pipe(Effect.provide(layer))
        yield* Write.send(Subname.create({ name, owner: Accounts.carol.address, resolver: null }))
          .pipe(Effect.provide(layer))
        const created = yield* Name.get({ name }).pipe(Effect.provide(layer))

        assert.isTrue(before.available)
        assert.deepInclude(created, { kind: "v2-native", owner: Accounts.carol.address, expiry: null })
      }),
    { meta: { cases: ["O29"] } }
  )

  it.effect("refuses an emancipated subname still on ENSv1 under a migrated locked parent", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* subnameSigner(Accounts.alice)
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
              args: ["child", Accounts.carol.address, zeroAddress, zeroAddress, 0n, maxUint64]
            })
          }]
        }))
      ).pipe(Effect.provide(layer))

      assert.strictEqual(taken.reason._tag, "NameNotAvailable")
      assert.strictEqual(reverted.reason._tag, "NameRequiresMigration")
    }))
})
