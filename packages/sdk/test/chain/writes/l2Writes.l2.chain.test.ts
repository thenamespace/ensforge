import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Name, Records, Resolver, Subname, Wrapper, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { L2 } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { ChainClock } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, hexToBigInt, isAddressEqual, namehash, zeroAddress } from "viem"

import { l2Client } from "../reads/reads.test-utils.ts"

const signing = (account: typeof Accounts.alice) => l2Client({ client: { account, storage: Plan.memoryStorage() } })

DevnetTest.layer(L2, { isolate: true })("writes on Basenames and Linea names, on their L2", (it) => {
  it.effect(
    "points a Basename at another resolver on Base",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* signing(Accounts.alice)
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
        const { l2, layer } = yield* signing(Accounts.alice)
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
        const alice = yield* signing(Accounts.alice)
        const bob = yield* signing(Accounts.bob)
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
        const { l2, layer } = yield* signing(Accounts.alice)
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
        const { l2, layer } = yield* signing(Accounts.alice)
        const parent = yield* l2.base.l2Fixtures.byId("namespaces.basenames.active")
        const name = `new.${parent.name}`

        const plan = yield* Write.prepare(
          Subname.create({ name, owner: Accounts.bob.address, records: { texts: { url: "https://new" } } })
        ).pipe(Effect.provide(layer))
        yield* Write.send(plan).pipe(Effect.provide(layer))
        const state = yield* Name.get({ name }).pipe(Effect.provide(layer))
        const records = yield* Records.get({ name, texts: ["url"] }).pipe(Effect.provide(layer))

        assert.strictEqual(plan.chainId, l2.base.chainId)
        assert.strictEqual(state.owner, Accounts.bob.address)
        assert.strictEqual(records.texts["url"], "https://new")
      }),
    { meta: { cases: ["N23"] } }
  )

  it.effect(
    "creates a Linea subname with fuses under a locked parent, and refuses ENSv2 options",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* signing(Accounts.alice)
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
        const { l2, layer } = yield* signing(Accounts.alice)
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
        const alice = yield* signing(Accounts.alice)
        const bob = yield* signing(Accounts.bob)
        const [basename, linea] = yield* Effect.all([
          alice.l2.base.l2Fixtures.byId("namespaces.basenames.active"),
          alice.l2.linea.l2Fixtures.byId("namespaces.linea.active")
        ])
        const subname = yield* alice.l2.base.l2Fixtures.byId("namespaces.basenames.subname")

        const plans = yield* Effect.forEach([basename, linea], ({ name }) =>
          Effect.tap(Write.prepare(Name.transfer({ name, to: Accounts.bob.address })), (plan) =>
            Write.send(plan)))
          .pipe(Effect.provide(alice.layer))
        yield* Write.send(Name.transfer({ name: subname.name, to: Accounts.carol.address })).pipe(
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
        assert.deepStrictEqual(owners, [Accounts.bob.address, Accounts.bob.address, Accounts.carol.address])
        assert.strictEqual(manager, Accounts.bob.address)
      })
  )

  it.effect(
    "refuses a transfer of a Linea name by another account, and ENSv2 options",
    () =>
      Effect.gen(function*() {
        const alice = yield* signing(Accounts.alice)
        const bob = yield* signing(Accounts.bob)
        const { name } = yield* alice.l2.linea.l2Fixtures.byId("namespaces.linea.active")

        const notOwner = yield* Effect.flip(Write.prepare(Name.transfer({ name, to: Accounts.carol.address }))).pipe(
          Effect.provide(bob.layer)
        )
        const ensV2 = yield* Effect.flip(
          Write.prepare(Name.transfer({ name, to: Accounts.carol.address, delegates: "revoke" }))
        ).pipe(Effect.provide(alice.layer))

        assert.strictEqual(notOwner.reason._tag, "NotOwner")
        assert.strictEqual(ensV2.reason._tag, "UnsupportedOnDeployment")
      })
  )

  it.effect(
    "writes a Linea subname whose wrapper expiry passed while its parent still controls it",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* signing(Accounts.bob)
        const { name } = yield* l2.linea.l2Fixtures.byId("namespaces.linea.subname")
        const parent = yield* Name.get({ name: "subparent.linea.eth" }).pipe(Effect.provide(layer))
        const { timestamp } = yield* l2.linea.use((client) => client.getBlock())
        const nameWrapper = yield* l2.linea.use((client) =>
          client.readContract({
            address: parent.registry ?? zeroAddress,
            abi: Abis.v1.ensRegistry,
            functionName: "owner",
            args: [namehash("subparent.linea.eth")]
          })
        )
        yield* l2.linea.send({
          account: Accounts.alice,
          to: nameWrapper,
          data: encodeFunctionData({
            abi: Abis.v1.nameWrapper,
            functionName: "setSubnodeOwner",
            args: [namehash("subparent.linea.eth"), "sub", Accounts.bob.address, 0, timestamp + 3600n]
          })
        })
        yield* ChainClock.advance(L2, "2 hours")

        yield* Write.send(Records.set({ name, texts: { url: "https://still.mine" } })).pipe(Effect.provide(layer))
        const state = yield* Name.get({ name }).pipe(Effect.provide(layer))
        const url = yield* l2.linea.use((client) =>
          client.readContract({
            address: state.resolver ?? zeroAddress,
            abi: Abis.v1.publicResolver,
            functionName: "text",
            args: [namehash(name), "url"]
          })
        )

        assert.deepInclude(state, {
          status: "registered",
          available: false,
          owner: Accounts.bob.address,
          expiry: timestamp + 3600n
        })
        assert.strictEqual(url, "https://still.mine")
      }),
    { meta: { cases: ["N08"] } }
  )

  it.effect(
    "updates a Basenames subname as its parent and as its holder, and a Linea subname as its parent",
    () =>
      Effect.gen(function*() {
        const alice = yield* signing(Accounts.alice)
        const bob = yield* signing(Accounts.bob)
        const basenames = yield* alice.l2.base.l2Fixtures.byId("namespaces.basenames.subname")
        const linea = yield* alice.l2.linea.l2Fixtures.byId("namespaces.linea.subname")
        const legacy = factAddress(
          (yield* alice.l2.base.l2Fixtures.byId("namespaces.basenames.legacy")).facts,
          "resolver"
        )

        yield* Write.send(Subname.update({ name: basenames.name, resolver: legacy })).pipe(Effect.provide(bob.layer))
        const plan = yield* Write.prepare(Subname.update({ name: basenames.name, owner: Accounts.carol.address }))
          .pipe(Effect.provide(alice.layer))
        yield* Write.send(plan).pipe(Effect.provide(alice.layer))
        yield* Write.send(Subname.update({ name: linea.name, owner: Accounts.carol.address })).pipe(
          Effect.provide(alice.layer)
        )
        const [basenameState, lineaState] = yield* Effect.forEach(
          [basenames, linea],
          ({ name }) => Name.get({ name })
        ).pipe(Effect.provide(alice.layer))

        assert.strictEqual(plan.chainId, alice.l2.base.chainId)
        assert.strictEqual(basenameState?.owner, Accounts.carol.address)
        assert.isTrue(
          basenameState?.resolver !== null && isAddressEqual(basenameState?.resolver ?? zeroAddress, legacy)
        )
        assert.strictEqual(lineaState?.owner, Accounts.carol.address)
      }),
    { meta: { cases: ["N23"] } }
  )

  it.effect("writes records on the resolver an earlier write of the same send gives a Basename", () =>
    Effect.gen(function*() {
      const { l2, layer } = yield* signing(Accounts.alice)
      const { name } = yield* l2.base.l2Fixtures.byId("namespaces.basenames.active")
      const legacy = factAddress((yield* l2.base.l2Fixtures.byId("namespaces.basenames.legacy")).facts, "resolver")

      const removed = yield* Effect.flip(
        Write.send([Resolver.set({ name, resolver: null }), Records.set({ name, texts: { com_ens: "lost" } })])
      ).pipe(Effect.provide(layer))
      yield* Write.send([Resolver.set({ name, resolver: legacy }), Records.set({ name, texts: { com_ens: "moved" } })])
        .pipe(Effect.provide(layer))
      const text = yield* Records.getText({ name, key: "com_ens" }).pipe(Effect.provide(layer))

      assert.strictEqual(removed.reason._tag, "ResolverNotFound")
      assert.strictEqual(text, "moved")
    }))

  it.effect("keeps every change to a Basenames and a Linea subname sent together, or refuses to undo one", () =>
    Effect.gen(function*() {
      const { l2, layer } = yield* signing(Accounts.alice)
      const names = yield* Effect.all([
        l2.base.l2Fixtures.byId("namespaces.basenames.subname"),
        l2.linea.l2Fixtures.byId("namespaces.linea.subname")
      ])

      const outcomes = yield* Effect.forEach(names, ({ name }) =>
        Effect.gen(function*() {
          const twin = `twin.${name.slice(name.indexOf(".") + 1)}`
          const undone = yield* Effect.flip(Write.send([
            Subname.update({ name, owner: Accounts.carol.address }),
            Subname.update({ name, resolver: null })
          ]))
          const twice = yield* Effect.flip(Write.send([
            Subname.create({ name: twin, owner: Accounts.bob.address, resolver: null }),
            Subname.create({ name: twin, owner: Accounts.carol.address, resolver: null })
          ]))
          yield* Write.send([
            Subname.update({ name, resolver: null }),
            Subname.update({ name, owner: Accounts.carol.address })
          ])
          const { owner, resolver } = yield* Name.get({ name })

          return [undone.reason._tag, twice.reason._tag, owner, resolver]
        })).pipe(Effect.provide(layer))

      assert.deepStrictEqual(outcomes, [
        ["PlanStale", "NameNotAvailable", Accounts.carol.address, null],
        ["PlanStale", "NameNotAvailable", Accounts.carol.address, null]
      ])
    }))

  it.effect(
    "removes a Basenames subname as its parent and a Linea subname as its holder",
    () =>
      Effect.gen(function*() {
        const alice = yield* signing(Accounts.alice)
        const bob = yield* signing(Accounts.bob)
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
