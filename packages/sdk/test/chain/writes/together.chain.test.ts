import { assert } from "@effect/vitest"
import type { Write as Writes } from "@ensforge/sdk"
import {
  Migration,
  Name,
  Permission,
  PrimaryName,
  Records,
  Registration,
  Registry,
  Resolver,
  Role,
  Subname,
  Write
} from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { type Address, zeroAddress } from "viem"

import { passingWaits, registrant } from "../registration/registration.test-utils.ts"
import { subnameSigner, v1Record } from "../subname/subname.test-utils.ts"

const alice = Accounts.alice.address
const bob = Accounts.bob.address
const carol = Accounts.carol.address

// Alice's ENSv2 name on a PermissionedResolver of hers, and a second one no name uses.
const nameOnResolver = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const { name } = yield* l1.fixtures.byId("v2.registered")
  const { value: { resolver } } = yield* Write.send(Resolver.deploy())
  const { value: { resolver: next } } = yield* Write.send(Resolver.deploy())
  yield* Write.send(Resolver.set({ name, resolver }))

  return { name, resolver, next }
})

// Alice's ENSv1 name, with a text record on the ENSv1 public resolver.
const v1NameWithRecords = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const { name } = yield* l1.fixtures.byId("migration.records.legacy")
  yield* Write.send(Records.set({ name, resolver: l1.ensV1.publicResolver.address, texts: { url: "old" } }))

  return name
})

const refusalOf = (writes: readonly [Writes.Write.Any, ...ReadonlyArray<Writes.Write.Any>]) =>
  Effect.flip(Write.send(writes)).pipe(Effect.map((error) => error.reason._tag))

DevnetTest.layer(Mainnet, { isolate: true })("writes on names an earlier write of the same send changes", (it) => {
  it.effect("writes records, access, roles, subnames and a primary name on the resolver an earlier write sets", () =>
    Effect.gen(function*() {
      const { layer } = yield* subnameSigner(Accounts.alice)

      yield* Effect.gen(function*() {
        const { name, next } = yield* nameOnResolver
        const allowed = (account: Address, key: string) =>
          Permission.check({ name, account, operation: { record: "text", key } }).pipe(
            Effect.map((check) => check.allowed)
          )

        // The name resolves back to alice on the resolver it leaves.
        yield* Write.send(Records.set({ name, addresses: { eth: alice } }))

        yield* Write.send([
          Resolver.set({ name, resolver: next }),
          Records.set({ name, texts: { url: "new" } }),
          Permission.setRecordAccess({ name, grantee: bob, records: { texts: ["avatar"] } }),
          Role.grant({ name, target: "resolver", root: true, grantee: carol, roles: ["setText"] }),
          PrimaryName.set({ name, ensureForward: true }),
          Subname.create({ name: `sub.${name}`, resolver: "parent" })
        ])

        assert.strictEqual(yield* Records.getText({ name, key: "url" }), "new")
        assert.deepStrictEqual(yield* Effect.all([allowed(bob, "avatar"), allowed(carol, "url")]), [true, true])
        assert.strictEqual(yield* PrimaryName.get({ address: alice }), name)
        assert.strictEqual((yield* Name.get({ name: `sub.${name}` })).resolver, next)
      }).pipe(Effect.provide(layer))
    }))

  it.effect("keeps the records of two writes that both switch a name to a resolver holding old ones", () =>
    Effect.gen(function*() {
      const { layer } = yield* subnameSigner(Accounts.alice)

      yield* Effect.gen(function*() {
        const { name, next, resolver } = yield* nameOnResolver
        yield* Write.send(Records.set({ name, resolver: next, texts: { url: "stale", avatar: "stale" } }))
        yield* Write.send(Resolver.set({ name, resolver }))

        yield* Write.send([
          Records.set({ name, resolver: next, texts: { url: "new" } }),
          Records.set({ name, resolver: next, texts: { description: "new" } })
        ])
        const { texts } = yield* Records.get({ name, texts: ["url", "description", "avatar"] })

        assert.deepStrictEqual(texts, { url: "new", description: "new", avatar: null })
      }).pipe(Effect.provide(layer))
    }))

  it.effect("refuses a write on an ENSv2 name that has to read what an earlier one changes", () =>
    Effect.gen(function*() {
      const { layer } = yield* subnameSigner(Accounts.alice)

      yield* Effect.gen(function*() {
        const { name, next, resolver } = yield* nameOnResolver
        const sub = `sub.${name}`
        yield* Write.send([
          Subname.create({ name: sub, resolver: null }),
          Records.set({ name, texts: { url: "old" } })
        ])
        const { value: { registry } } = yield* Write.send(Registry.deploy())
        const attach = Registry.attach({ name, registry, replace: true })

        const refusals = yield* Effect.all({
          copiedRecords: refusalOf([
            Records.set({ name, texts: { url: "new" } }),
            Resolver.set({ name, resolver: next, records: "copy" })
          ]),
          undeployedResolver: refusalOf([Resolver.deploy({ name }), Records.set({ name, texts: { url: "new" } })]),
          sharedHandover: refusalOf([
            Records.set({ name: sub, resolver, texts: { url: "sub" } }),
            Name.transfer({ name, to: bob, records: "handover" })
          ]),
          regeneratedToken: refusalOf([
            Role.grant({ name, target: "registry", grantee: bob, roles: ["setResolver"] }),
            Name.transfer({ name, to: carol })
          ]),
          movedResolver: refusalOf([attach, Resolver.set({ name: sub, resolver })]),
          movedTransfer: refusalOf([attach, Name.transfer({ name: sub, to: bob })]),
          undeployedRegistry: refusalOf([
            Registry.deploy({ attachTo: name, replace: true }),
            Registry.setUri({ name, uri: "ipfs://uri" })
          ])
        })

        assert.deepStrictEqual(refusals, {
          copiedRecords: "PlanStale",
          undeployedResolver: "PlanStale",
          sharedHandover: "PlanStale",
          regeneratedToken: "PlanStale",
          movedResolver: "PlanStale",
          movedTransfer: "PlanStale",
          undeployedRegistry: "PlanStale"
        })
      }).pipe(Effect.provide(layer))
    }))

  it.effect("sends writes that do not depend on each other together, on one name and on several", () =>
    Effect.gen(function*() {
      const { layer } = yield* subnameSigner(Accounts.alice)

      yield* Effect.gen(function*() {
        const { name, resolver } = yield* nameOnResolver
        const sub = `sub.${name}`
        const other = `other.${name}`
        const { value: { resolver: another } } = yield* Write.send(Resolver.deploy())
        yield* Write.send(Subname.create({ name: other, resolver: null }))

        yield* Write.send([
          Subname.create({ name: sub, resolver: null }),
          Records.set({ name, texts: { url: "own" } }),
          Role.grant({ name: other, target: "registry", grantee: carol, roles: ["setResolver"] }),
          Resolver.set({ name: other, resolver: another }),
          Name.transfer({ name, to: bob, records: "handover" })
        ])
        const states = yield* Effect.all([Name.get({ name }), Name.get({ name: sub }), Name.get({ name: other })])
        const written = yield* Permission.check({ name, account: bob, operation: { record: "text", key: "url" } })

        assert.deepStrictEqual(states.map((state) => [state.owner, state.resolver]), [
          [bob, resolver],
          [alice, null],
          [alice, another]
        ])
        assert.strictEqual(yield* Records.getText({ name, key: "url" }), "own")
        assert.isTrue(written.allowed)
      }).pipe(Effect.provide(layer))
    }))

  it.effect("refuses a registry for a parent known by its hash, when an earlier subname gave it one", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* subnameSigner(Accounts.alice)
      const { name } = yield* l1.fixtures.byId("v2.unlabelled")

      const refusal = yield* refusalOf([
        Subname.create({ name: `sub.${name}`, resolver: null }),
        Registry.deploy({ attachTo: name })
      ]).pipe(Effect.provide(layer))

      assert.strictEqual(refusal, "SubregistryExists")
    }))

  for (const id of ["v1.wrapped.sub", "v1.subname"] as const) {
    it.effect(`keeps every change to an ENSv1 subname, or refuses to undo one: ${id}`, () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
        const { name } = yield* l1.fixtures.byId(id)
        const parent = name.slice(name.indexOf(".") + 1)
        const twin = `twin.${parent}`
        const resolver = l1.ensV1.publicResolver.address
        const ownerOf = ({ registryOwner, wrapper }: Effect.Success<ReturnType<typeof v1Record>>) =>
          id === "v1.subname" ? registryOwner : wrapper.owner

        yield* Effect.gen(function*() {
          const undone = yield* refusalOf([
            Subname.update({ name, owner: carol }),
            Subname.update({ name, resolver: null })
          ])
          const twice = yield* refusalOf([
            Subname.create({ name: twin, owner: bob, resolver: null }),
            Subname.create({ name: twin, owner: carol, resolver: null })
          ])
          yield* Write.send([Subname.update({ name, resolver }), Subname.update({ name, owner: carol })])
          const record = yield* v1Record(name)

          assert.deepStrictEqual([undone, twice], ["PlanStale", "NameNotAvailable"])
          assert.deepStrictEqual([ownerOf(record), record.resolver], [carol, resolver])
        }).pipe(Effect.provide(layer))
      }))
  }

  it.effect("refuses to update an ENSv1 subname an earlier write transfers", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* subnameSigner(Accounts.alice)
      const { name: parent } = yield* l1.fixtures.byId("v1.wrapped")
      const name = `mine.${parent}`

      yield* Effect.gen(function*() {
        yield* Write.send(Subname.create({ name, resolver: null }))
        const refusal = yield* refusalOf([
          Name.transfer({ name, to: carol }),
          Subname.update({ name, resolver: l1.ensV1.publicResolver.address })
        ])

        assert.strictEqual(refusal, "PlanStale")
      }).pipe(Effect.provide(layer))
    }))

  it.effect("migrates with the resolver an earlier write sets, and refuses to carry over what it changes", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* registrant(Accounts.alice)

      yield* Effect.gen(function*() {
        const name = yield* v1NameWithRecords
        const sub = `sub.${name}`
        yield* Write.send(Subname.create({ name: sub, resolver: null }))
        const resolver = l1.ensV2.publicResolver.address
        const refusals = yield* Effect.all({
          records: refusalOf([
            Records.set({ name, texts: { url: "new" } }),
            Migration.migrate({ names: name, resolver: "new", allowIncompleteRecords: true })
          ]),
          subname: refusalOf([
            Subname.update({ name: sub, owner: bob }),
            Migration.migrate({ names: { name, subnames: [sub] }, resolver: "keep" })
          ])
        })
        const before = yield* Name.get({ name })
        yield* Write.send([
          Registration.renew({ names: name, duration: Registration.years(1) }),
          Resolver.set({ name, resolver }),
          Migration.migrate({ names: name, resolver: "keep" })
        ])
        const after = yield* Name.get({ name })

        assert.deepStrictEqual(refusals, { records: "PlanStale", subname: "PlanStale" })
        assert.deepInclude(after, { kind: "v2-migrated", owner: alice, resolver })
        assert.notStrictEqual(before.resolver, resolver)
      }).pipe(Effect.provide(layer))
    }))

  it.effect("registers two names together on the shared resolver the first deploys", () =>
    Effect.gen(function*() {
      const { layer } = yield* registrant()
      const duration = Registration.years(1)

      const { plan, value } = yield* passingWaits((onStep) =>
        Write.send([
          Registration.register({ names: "together-one.eth", duration }),
          Registration.register({ names: "together-two.eth", duration })
        ], { onStep })
      ).pipe(Effect.provide(layer))
      const states = yield* Effect.forEach(
        ["together-one.eth", "together-two.eth"],
        (name) => Name.get({ name })
      ).pipe(Effect.provide(layer))

      assert.lengthOf(plan.deploys, 1)
      assert.deepStrictEqual(states.map((state) => state.resolver), [
        plan.deploys[0]?.address ?? zeroAddress,
        plan.deploys[0]?.address ?? zeroAddress
      ])
      assert.deepStrictEqual(value.map(({ names }) => names.map(({ name }) => name)), [
        ["together-one.eth"],
        ["together-two.eth"]
      ])
    }))
})
