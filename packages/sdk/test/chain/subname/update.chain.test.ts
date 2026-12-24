import { assert } from "@effect/vitest"
import { Abis, Roles } from "@ensforge/contracts"
import { Name, Subname, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { ChainClock } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, getAddress, labelhash, namehash, zeroAddress } from "viem"

import { subnameSigner, v1Record } from "./subname.test-utils.ts"

// Any contract address works as a resolver the update points at.
const resolverOf = (l1: { readonly ensV1: { readonly publicResolver: { readonly address: Address } } }) =>
  l1.ensV1.publicResolver.address

DevnetTest.layer(Mainnet, { isolate: true })("Subname.update on the Mainnet devnet", (it) => {
  it.effect(
    "keeps a wrapped subname wrapped when its unwrapped parent changes its resolver, and lets its holder change it",
    () =>
      Effect.gen(function*() {
        const alice = yield* subnameSigner(Accounts.alice)
        const bob = yield* subnameSigner(Accounts.bob)
        const { name } = yield* alice.l1.fixtures.byId("v1.wrapped.sub.unwrapped-parent")

        yield* Write.send(Subname.update({ name, resolver: null })).pipe(Effect.provide(alice.layer))
        const afterParent = yield* v1Record(name)
        const holder = yield* Write.prepare(Subname.update({ name, resolver: resolverOf(alice.l1) }))
          .pipe(Effect.provide(bob.layer))
        yield* Write.send(holder).pipe(Effect.provide(bob.layer))
        const afterHolder = yield* v1Record(name)

        assert.strictEqual(afterParent.registryOwner, alice.l1.ensV1.nameWrapper.address)
        assert.strictEqual(afterParent.wrapper.owner, Accounts.bob.address)
        assert.strictEqual(afterParent.resolver, zeroAddress)
        assert.deepStrictEqual(holder.calls.map((call) => call.to), [alice.l1.ensV1.nameWrapper.address])
        assert.strictEqual(afterHolder.resolver, resolverOf(alice.l1))
      }),
    { meta: { cases: ["O10"] } }
  )

  it.effect(
    "lets the holder of an unwrapped subname under a wrapped parent change it, and refuses the parent alone",
    () =>
      Effect.gen(function*() {
        const alice = yield* subnameSigner(Accounts.alice)
        const bob = yield* subnameSigner(Accounts.bob)
        const { name } = yield* alice.l1.fixtures.byId("v1.unwrapped.sub.wrapped-parent")

        const refused = yield* Effect.flip(
          Write.prepare(Subname.update({ name, owner: Accounts.carol.address })).pipe(Effect.provide(alice.layer))
        )
        yield* Write.send(Subname.update({ name, resolver: resolverOf(alice.l1), owner: Accounts.carol.address }))
          .pipe(Effect.provide(bob.layer))
        const record = yield* v1Record(name)

        assert.strictEqual(refused.reason._tag, "NameNotWrapped")
        assert.strictEqual(record.registryOwner, Accounts.carol.address)
        assert.strictEqual(record.resolver, resolverOf(alice.l1))
      }),
    { meta: { cases: ["O11"] } }
  )

  it.effect(
    "rewrites a parent-controlled subname from its wrapped parent",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v1.wrapped.sub")

        yield* Write.send(Subname.update({ name, owner: Accounts.carol.address })).pipe(Effect.provide(layer))
        const record = yield* v1Record(name)

        assert.strictEqual(record.wrapper.owner, Accounts.carol.address)
      }),
    { meta: { cases: ["M:A9", "M:D8"] } }
  )

  it.effect(
    "extends an emancipated subname from its parent but refuses rewriting it",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v1.wrapped.sub.emancipated")
        const before = yield* v1Record(name)
        const parentExpiry = (yield* v1Record(name.split(".").slice(1).join("."))).wrapper.expiry

        const refused = yield* Effect.flip(
          Write.prepare(Subname.update({ name, owner: Accounts.carol.address })).pipe(Effect.provide(layer))
        )
        yield* Write.send(Subname.update({ name, expiry: parentExpiry })).pipe(Effect.provide(layer))
        const after = yield* v1Record(name)

        assert.strictEqual(refused.reason._tag, "FuseBurned")
        assert.isAtLeast(Number(after.wrapper.expiry), Number(before.wrapper.expiry))
        assert.strictEqual(after.wrapper.owner, Accounts.bob.address)
      }),
    { meta: { cases: ["W03", "M:A10", "A08"] } }
  )

  it.effect("lets the account approved for the parent's token extend a subname, and change nothing else", () =>
    Effect.gen(function*() {
      const alice = yield* subnameSigner(Accounts.alice)
      const approved = yield* subnameSigner(Accounts.approved)
      const { name: parent } = yield* alice.l1.fixtures.byId("v1.wrapped.approved")
      const name = `kid.${parent}`
      const longest = (yield* v1Record(parent)).wrapper.expiry
      yield* Write.send(
        Subname.create({ name, owner: Accounts.bob.address, resolver: null, expiry: longest - 86_400n })
      ).pipe(Effect.provide(alice.layer))

      const refused = yield* Effect.flip(
        Write.prepare(Subname.update({ name, resolver: resolverOf(alice.l1), expiry: longest }))
      ).pipe(Effect.provide(approved.layer))
      yield* Write.send(Subname.update({ name, expiry: longest })).pipe(Effect.provide(approved.layer))
      const after = yield* v1Record(name)

      assert.strictEqual(refused._tag, "AuthorizationError")
      assert.strictEqual(after.wrapper.expiry, longest)
    }))

  it.effect(
    "extends a subname as its holder only with canExtendExpiry",
    () =>
      Effect.gen(function*() {
        const bob = yield* subnameSigner(Accounts.bob)
        const extendable = yield* bob.l1.fixtures.byId("v1.wrapped.sub.can-extend")
        const emancipated = yield* bob.l1.fixtures.byId("v1.wrapped.sub.emancipated")
        const expiry = (yield* v1Record(extendable.name)).wrapper.expiry

        const refused = yield* Effect.flip(
          Write.prepare(Subname.update({ name: emancipated.name, expiry: expiry + 1n })).pipe(
            Effect.provide(bob.layer)
          )
        )
        const plan = yield* Write.prepare(Subname.update({ name: extendable.name, expiry })).pipe(
          Effect.provide(bob.layer)
        )
        yield* Write.send(plan).pipe(Effect.provide(bob.layer))

        assert.strictEqual(refused.reason._tag, "FuseBurned")
        assert.strictEqual(plan.calls.length, 1)
      }),
    { meta: { cases: ["W14", "M:A10"] } }
  )

  it.effect(
    "refuses an expired emancipated subname, which only a new create brings back",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v1.wrapped.sub.expired-emancipated")

        const refused = yield* Effect.flip(
          Write.prepare(Subname.update({ name, resolver: null })).pipe(Effect.provide(layer))
        )

        assert.strictEqual(refused.reason._tag, "NameExpired")
      }),
    { meta: { cases: ["W05"] } }
  )

  it.effect(
    "refuses an ownerless registry row that keeps its resolver",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
        const { name, facts } = yield* l1.fixtures.byId("v1.subname.deleted")

        const refused = yield* Effect.flip(Write.prepare(Subname.remove({ name })).pipe(Effect.provide(layer)))
        const state = yield* Name.get({ name }).pipe(Effect.provide(layer))

        assert.strictEqual(refused.reason._tag, "NameNotRegistered")
        assert.strictEqual(state.resolver, getAddress(String(facts["resolver"])))
      }),
    { meta: { cases: ["O12"] } }
  )

  it.effect(
    "renews an ENSv2 subname with renew at its registry's root, and refuses renew on the token alone",
    () =>
      Effect.gen(function*() {
        const alice = yield* subnameSigner(Accounts.alice)
        const bob = yield* subnameSigner(Accounts.bob)
        const { name, facts } = yield* alice.l1.fixtures.byId("v2.subnames")
        const registry = getAddress(String(facts["registry"]))
        const tokenId = BigInt(String(facts["tokenId"]))
        yield* alice.l1.send({
          account: Accounts.alice,
          to: registry,
          data: encodeFunctionData({
            abi: Abis.v2.userRegistry,
            functionName: "grantRoles",
            args: [tokenId, Roles.registry.renew, Accounts.bob.address]
          })
        })
        const { expiry } = yield* Name.get({ name }).pipe(Effect.provide(alice.layer))
        const later = (expiry ?? 0n) + 86_400n

        const refused = yield* Effect.flip(
          Write.prepare(Subname.update({ name, expiry: later })).pipe(Effect.provide(bob.layer))
        )
        const reduced = yield* Effect.flip(
          Write.prepare(Subname.update({ name, expiry: (expiry ?? 0n) - 1n })).pipe(Effect.provide(alice.layer))
        )
        yield* Write.send(Subname.update({ name, expiry: later })).pipe(Effect.provide(alice.layer))
        const renewed = yield* Name.get({ name }).pipe(Effect.provide(alice.layer))

        assert.strictEqual(refused.reason._tag, "MissingRoles")
        assert.strictEqual(reduced.reason._tag, "InvalidExpiry")
        assert.strictEqual(renewed.expiry, later)
      }),
    { meta: { cases: ["W39"] } }
  )

  it.effect("decodes CannotReduceExpiry and LabelExpired from plans the chain moved past", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* subnameSigner(Accounts.alice)
      const { name, facts } = yield* l1.fixtures.byId("v2.subnames")
      const registry = getAddress(String(facts["registry"]))
      const tokenId = BigInt(String(facts["tokenId"]))
      const { expiry } = yield* Name.get({ name }).pipe(Effect.provide(layer))
      const current = expiry ?? 0n
      const renew = yield* Write.prepare(Subname.update({ name, expiry: current + 10n })).pipe(Effect.provide(layer))
      const resolver = yield* Write.prepare(Subname.update({ name, resolver: resolverOf(l1) })).pipe(
        Effect.provide(layer)
      )

      yield* l1.send({
        account: Accounts.alice,
        to: registry,
        data: encodeFunctionData({ abi: Abis.v2.userRegistry, functionName: "renew", args: [tokenId, current + 20n] })
      })
      const reduced = yield* Effect.flip(Write.send(renew).pipe(Effect.provide(layer)))
      yield* ChainClock.warp(Mainnet, current + 21n)
      const lapsed = yield* Effect.flip(Write.send(resolver).pipe(Effect.provide(layer)))

      assert.strictEqual(reduced.reason._tag, "InvalidExpiry")
      assert.strictEqual(lapsed.reason._tag, "NameExpired")
    }))

  it.effect("decodes the NameWrapper's Unauthorised and NameIsNotWrapped from plans the chain moved past", () =>
    Effect.gen(function*() {
      const alice = yield* subnameSigner(Accounts.alice)
      const bob = yield* subnameSigner(Accounts.bob)
      const { name, facts } = yield* alice.l1.fixtures.byId("v1.wrapped.sub")
      const nameWrapper = alice.l1.ensV1.nameWrapper.address
      const parentExpiry = (yield* v1Record(String(facts["parent"]))).wrapper.expiry
      const holder = yield* Write.prepare(Subname.update({ name, resolver: null })).pipe(Effect.provide(bob.layer))
      const parent = yield* Write.prepare(Subname.update({ name, expiry: parentExpiry })).pipe(
        Effect.provide(alice.layer)
      )

      // Bob unwraps the subname: he no longer holds a token, and the NameWrapper no longer holds the name.
      yield* alice.l1.send({
        account: Accounts.bob,
        to: nameWrapper,
        data: encodeFunctionData({
          abi: Abis.v1.nameWrapper,
          functionName: "unwrap",
          args: [namehash(String(facts["parent"])), labelhash(name.split(".")[0] ?? ""), Accounts.bob.address]
        })
      })
      const unauthorised = yield* Effect.flip(Write.send(holder).pipe(Effect.provide(bob.layer)))
      const notWrapped = yield* Effect.flip(Write.send(parent).pipe(Effect.provide(alice.layer)))

      assert.strictEqual(unauthorised.reason._tag, "NotOwner")
      assert.strictEqual(notWrapped.reason._tag, "NameNotWrapped")
    }))
})
