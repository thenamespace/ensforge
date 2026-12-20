import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Name, Records, Resolver, Subname, Wrapper, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { hexToBigInt, isAddressEqual, namehash, zeroAddress } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { L2 } from "../../devnet/index.ts"
import { l2Client } from "../reads/reads.test-utils.ts"

const signing = (account: typeof accounts.alice) => l2Client({ client: { account, storage: Plan.memoryStorage() } })

DevnetTest.layer(L2)("writes on Basenames and Linea names, on their L2", (it) => {
  it.layer(DevnetTest.isolated(L2), { buildPerTest: true })((it) => {
    it.effect(
      "points a Basename at another resolver on Base",
      () =>
        Effect.gen(function*() {
          const { l2, layer } = yield* signing(accounts.alice)
          const fixture = yield* l2.base.l2Fixtures.byId("namespaces.basenames.active")
          const legacy = factAddress((yield* l2.base.l2Fixtures.byId("namespaces.basenames.legacy")).facts, "resolver")

          const plan = yield* Write.prepare(Resolver.set({ name: fixture.name, resolver: legacy })).pipe(
            Effect.provide(layer)
          )
          yield* Write.send(plan).pipe(Effect.provide(layer))
          const info = yield* Resolver.get({ name: fixture.name }).pipe(Effect.provide(layer))

          assert.strictEqual(plan.chainId, l2.base.chainId)
          assert.isTrue(info !== null && isAddressEqual(info.address, legacy))
          assert.strictEqual(info?.chainId, l2.base.chainId)
        }),
      { meta: { cases: ["N23"] } }
    )

    it.effect(
      "switches a Basename's resolver with its records in one write",
      () =>
        Effect.gen(function*() {
          const { l2, layer } = yield* signing(accounts.alice)
          const fixture = yield* l2.base.l2Fixtures.byId("namespaces.basenames.active")
          const legacy = factAddress((yield* l2.base.l2Fixtures.byId("namespaces.basenames.legacy")).facts, "resolver")

          yield* Write.send(Records.set({ name: fixture.name, resolver: legacy, texts: { com_ens: "moved" } })).pipe(
            Effect.provide(layer)
          )
          const info = yield* Resolver.get({ name: fixture.name }).pipe(Effect.provide(layer))
          const text = yield* Records.get({ name: fixture.name, texts: ["com_ens"] }).pipe(Effect.provide(layer))

          assert.isTrue(info !== null && isAddressEqual(info.address, legacy))
          assert.strictEqual(text.texts["com_ens"], "moved")
        }),
      { meta: { cases: ["N23"] } }
    )

    it.effect(
      "refuses another resolver on a Linea name, another account's Basename, and other L2 families",
      () =>
        Effect.gen(function*() {
          const alice = yield* signing(accounts.alice)
          const bob = yield* signing(accounts.bob)
          const linea = yield* alice.l2.linea.l2Fixtures.byId("namespaces.linea.active")
          const basename = yield* alice.l2.base.l2Fixtures.byId("namespaces.basenames.active")
          const other = factAddress(basename.facts, "resolver")

          const resolverRefused = yield* Effect.flip(Write.prepare(Resolver.set({ name: linea.name, resolver: other })))
            .pipe(Effect.provide(alice.layer))
          const ownerRefused = yield* Effect.flip(Write.prepare(Resolver.set({ name: basename.name, resolver: null })))
            .pipe(Effect.provide(bob.layer))

          const celo = yield* alice.l2.celo.l2Fixtures.byId("namespaces.celonames.active")
          const familyRefused = yield* Effect.flip(Write.prepare(Resolver.set({ name: celo.name, resolver: null })))
            .pipe(Effect.provide(alice.layer))

          assert.strictEqual(resolverRefused.reason._tag, "UnsupportedOnDeployment")
          assert.strictEqual(ownerRefused.reason._tag, "NotOwner")
          assert.strictEqual(familyRefused.reason._tag, "NameExternal")
        }),
      { meta: { cases: ["N23"] } }
    )

    it.effect(
      "sets the TTL of a Basename and a Linea name on their L2",
      () =>
        Effect.gen(function*() {
          const { l2, layer } = yield* signing(accounts.alice)
          const names = yield* Effect.all([
            l2.base.l2Fixtures.byId("namespaces.basenames.active"),
            l2.linea.l2Fixtures.byId("namespaces.linea.active")
          ])

          const plans = yield* Effect.forEach(names, (fixture) =>
            Effect.tap(
              Write.prepare(Name.setTtl({ name: fixture.name, ttl: 3600n })),
              (plan) => Write.send(plan)
            )).pipe(Effect.provide(layer))
          const states = yield* Effect.forEach(names, (fixture) => Name.get({ name: fixture.name })).pipe(
            Effect.provide(layer)
          )

          assert.deepStrictEqual(plans.map((plan) => plan.chainId), [l2.base.chainId, l2.linea.chainId])
          assert.deepStrictEqual(states.map((state) => state.ttl), [3600n, 3600n])
        }),
      { meta: { cases: ["N23"] } }
    )

    it.effect(
      "creates a Basenames subname for another owner with records, from its parent on Base",
      () =>
        Effect.gen(function*() {
          const { l2, layer } = yield* signing(accounts.alice)
          const parent = yield* l2.base.l2Fixtures.byId("namespaces.basenames.active")
          const name = `new.${parent.name}`

          const plan = yield* Write.prepare(
            Subname.create({ name, owner: accounts.bob.address, records: { texts: { url: "https://new" } } })
          ).pipe(Effect.provide(layer))
          yield* Write.send(plan).pipe(Effect.provide(layer))
          const state = yield* Name.get({ name }).pipe(Effect.provide(layer))
          const records = yield* Records.get({ name, texts: ["url"] }).pipe(Effect.provide(layer))

          assert.strictEqual(plan.chainId, l2.base.chainId)
          assert.strictEqual(state.owner, accounts.bob.address)
          assert.strictEqual(records.texts["url"], "https://new")
        }),
      { meta: { cases: ["N23"] } }
    )

    it.effect(
      "creates a Linea subname with fuses under a locked parent, and refuses ENSv2 options",
      () =>
        Effect.gen(function*() {
          const { l2, layer } = yield* signing(accounts.alice)
          const parent = yield* l2.linea.l2Fixtures.byId("namespaces.linea.locked")
          const name = `new.${parent.name}`

          const refused = yield* Effect.flip(Write.prepare(Subname.create({ name, emancipate: true }))).pipe(
            Effect.provide(layer)
          )
          yield* Write.send(Subname.create({ name, fuses: ["parentCannotControl"] })).pipe(Effect.provide(layer))
          const nameWrapper = l2.linea.l2Namespaces.linea?.nameWrapper.address ?? zeroAddress
          const [, fuses] = yield* l2.linea.use((client) =>
            client.readContract({
              address: nameWrapper,
              abi: Abis.v1.nameWrapper,
              functionName: "getData",
              args: [hexToBigInt(namehash(name))]
            })
          )

          assert.strictEqual(refused.reason._tag, "UnsupportedOnDeployment")
          assert.isTrue(Wrapper.hasFuse(fuses, "parentCannotControl"))
        }),
      { meta: { cases: ["N23"] } }
    )

    it.effect(
      "refuses a resolver change on a Linea name that burned cannotSetResolver before signing",
      () =>
        Effect.gen(function*() {
          const { l2, layer } = yield* signing(accounts.alice)
          const fixture = yield* l2.linea.l2Fixtures.byId("namespaces.linea.locked")

          const error = yield* Effect.flip(Write.prepare(Resolver.set({ name: fixture.name, resolver: "default" })))
            .pipe(Effect.provide(layer))

          assert.strictEqual(error.reason._tag, "FuseBurned")
        }),
      { meta: { cases: ["N24"] } }
    )

    it.effect(
      "transfers a Basename, a Linea name and a Basenames subname on their L2",
      () =>
        Effect.gen(function*() {
          const alice = yield* signing(accounts.alice)
          const bob = yield* signing(accounts.bob)
          const [basename, linea] = yield* Effect.all([
            alice.l2.base.l2Fixtures.byId("namespaces.basenames.active"),
            alice.l2.linea.l2Fixtures.byId("namespaces.linea.active")
          ])
          const subname = yield* alice.l2.base.l2Fixtures.byId("namespaces.basenames.subname")

          const plans = yield* Effect.forEach([basename, linea], ({ name }) =>
            Effect.tap(Write.prepare(Name.transfer({ name, to: accounts.bob.address })), (plan) =>
              Write.send(plan)))
            .pipe(Effect.provide(alice.layer))
          yield* Write.send(Name.transfer({ name: subname.name, to: accounts.carol.address })).pipe(
            Effect.provide(bob.layer)
          )
          const owners = yield* Effect.forEach(
            [basename, linea, subname],
            ({ name }) =>
              Effect.map(Name.get({ name }), (state) => state.owner)
          ).pipe(Effect.provide(alice.layer))
          const manager = yield* alice.l2.base.use((client) =>
            client.readContract({
              address: alice.l2.base.l2Namespaces.basenames?.registry.address ?? zeroAddress,
              abi: Abis.v1.ensRegistry,
              functionName: "owner",
              args: [namehash(basename.name)]
            })
          )

          assert.deepStrictEqual(plans.map((plan) => plan.chainId), [alice.l2.base.chainId, alice.l2.linea.chainId])
          assert.deepStrictEqual(owners, [accounts.bob.address, accounts.bob.address, accounts.carol.address])
          assert.strictEqual(manager, accounts.bob.address)
        })
    )

    it.effect(
      "refuses a transfer of a Linea name by another account, and ENSv2 options",
      () =>
        Effect.gen(function*() {
          const alice = yield* signing(accounts.alice)
          const bob = yield* signing(accounts.bob)
          const { name } = yield* alice.l2.linea.l2Fixtures.byId("namespaces.linea.active")

          const notOwner = yield* Effect.flip(Write.prepare(Name.transfer({ name, to: accounts.carol.address }))).pipe(
            Effect.provide(bob.layer)
          )
          const ensV2 = yield* Effect.flip(
            Write.prepare(Name.transfer({ name, to: accounts.carol.address, delegates: "revoke" }))
          ).pipe(Effect.provide(alice.layer))

          assert.strictEqual(notOwner.reason._tag, "NotOwner")
          assert.strictEqual(ensV2.reason._tag, "UnsupportedOnDeployment")
        })
    )

    it.effect(
      "updates a Basenames subname as its parent and as its holder, and a Linea subname as its parent",
      () =>
        Effect.gen(function*() {
          const alice = yield* signing(accounts.alice)
          const bob = yield* signing(accounts.bob)
          const basenames = yield* alice.l2.base.l2Fixtures.byId("namespaces.basenames.subname")
          const linea = yield* alice.l2.linea.l2Fixtures.byId("namespaces.linea.subname")
          const legacy = factAddress(
            (yield* alice.l2.base.l2Fixtures.byId("namespaces.basenames.legacy")).facts,
            "resolver"
          )

          yield* Write.send(Subname.update({ name: basenames.name, resolver: legacy })).pipe(Effect.provide(bob.layer))
          const plan = yield* Write.prepare(Subname.update({ name: basenames.name, owner: accounts.carol.address }))
            .pipe(Effect.provide(alice.layer))
          yield* Write.send(plan).pipe(Effect.provide(alice.layer))
          yield* Write.send(Subname.update({ name: linea.name, owner: accounts.carol.address })).pipe(
            Effect.provide(alice.layer)
          )
          const [basenameState, lineaState] = yield* Effect.forEach(
            [basenames, linea],
            ({ name }) => Name.get({ name })
          ).pipe(Effect.provide(alice.layer))

          assert.strictEqual(plan.chainId, alice.l2.base.chainId)
          assert.strictEqual(basenameState?.owner, accounts.carol.address)
          assert.isTrue(
            basenameState?.resolver !== null && isAddressEqual(basenameState?.resolver ?? zeroAddress, legacy)
          )
          assert.strictEqual(lineaState?.owner, accounts.carol.address)
        }),
      { meta: { cases: ["N23"] } }
    )

    it.effect(
      "removes a Basenames subname as its parent and a Linea subname as its holder",
      () =>
        Effect.gen(function*() {
          const alice = yield* signing(accounts.alice)
          const bob = yield* signing(accounts.bob)
          const basenames = yield* alice.l2.base.l2Fixtures.byId("namespaces.basenames.subname")
          const linea = yield* alice.l2.linea.l2Fixtures.byId("namespaces.linea.subname")

          yield* Write.send(Subname.remove({ name: basenames.name })).pipe(Effect.provide(alice.layer))
          yield* Write.send(Subname.remove({ name: linea.name })).pipe(Effect.provide(bob.layer))
          const owners = yield* Effect.forEach(
            [basenames, linea],
            ({ name }) => Effect.map(Name.get({ name }), (state) => state.owner)
          ).pipe(Effect.provide(alice.layer))

          assert.deepStrictEqual(owners, [null, null])
        }),
      { meta: { cases: ["N23"] } }
    )
  })
})
