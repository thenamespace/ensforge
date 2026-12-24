import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Permission, Subname, Wrapper, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { type Address, decodeFunctionData, encodeFunctionData, labelhash, namehash } from "viem"

import { signerOn } from "../writes/writes.test-utils.ts"

// The error a simulation of `calls`, sent by the layer's account, decodes from its revert.
const revertOf = (calls: ReadonlyArray<{ readonly to: Address; readonly data: `0x${string}` }>) =>
  Effect.map(Write.simulate(Write.fromCalls({ calls })), (simulation) => simulation.steps[0]?.error)

const reasonOf = (write: Parameters<typeof Write.prepare>[0]) =>
  Effect.map(Effect.flip(Write.prepare(write)), (error) => error.reason._tag)

// The fuses and expiry a plan's `setChildFuses` call burns and sets.
const childFusesOf = (plan: { readonly calls: ReadonlyArray<{ readonly data: `0x${string}` }> }) => {
  const { args } = decodeFunctionData({ abi: Abis.v1.nameWrapper, data: plan.calls[0]?.data ?? "0x" })

  return { fuses: args?.[2], expiry: args?.[3] }
}

const days = (count: bigint) => count * 86_400n

DevnetTest.layer(Mainnet, { isolate: true })("Wrapper fuses on the Mainnet devnet", (it) => {
  it.effect(
    "reads wrapped names, and expired ones without fuses, keeping a parent-controlled holder",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const ids = [
          "v1.wrapped",
          "v1.unwrapped",
          "v1.wrapped.expired",
          "v1.wrapped.sub.expired",
          "v1.wrapped.sub.expired-emancipated"
        ]
        const fixtures = yield* Effect.forEach(ids, l1.fixtures.byId)

        const [wrapped, unwrapped, expired, stale, lapsed] = yield* Effect.forEach(
          fixtures,
          ({ name }) => Wrapper.getFuses({ name })
        ).pipe(Effect.provide(layer))

        assert.deepStrictEqual(wrapped, {
          owner: Accounts.alice.address,
          fuses: Wrapper.fuses.parentCannotControl | Wrapper.fuses.isDotEth,
          burned: ["parentCannotControl", "isDotEth"],
          unknownFuses: 0,
          expiry: BigInt(String(fixtures[0]?.facts["wrapperExpiry"])),
          chainId: l1.chainId
        })
        assert.isNull(unwrapped)
        assert.deepInclude(expired, { owner: null, fuses: 0, burned: [] })
        assert.deepInclude(stale, { owner: Accounts.bob.address, fuses: 0 })
        assert.deepInclude(lapsed, { owner: null, fuses: 0 })
      }),
    { meta: { cases: ["W05", "W09", "M:A12"] } }
  )

  it.effect("reports bits no fuse names as unknown fuses, bit 31 included, as uint32", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.alice)
      const { name, node } = yield* l1.fixtures.byId("v1.wrapped.locked")
      const sub = yield* l1.fixtures.byId("v1.wrapped.sub")
      const parent = yield* Wrapper.getFuses({ name: "w-parent.eth" }).pipe(Effect.provide(layer))
      const topBit = 0x8000_0000
      yield* l1.send({
        account: Accounts.alice,
        to: l1.ensV1.nameWrapper.address,
        data: encodeFunctionData({ abi: Abis.v1.nameWrapper, functionName: "setFuses", args: [node, 128] })
      })
      yield* l1.send({
        account: Accounts.alice,
        to: l1.ensV1.nameWrapper.address,
        data: encodeFunctionData({
          abi: Abis.v1.nameWrapper,
          functionName: "setChildFuses",
          args: [
            namehash("w-parent.eth"),
            labelhash(sub.name.split(".")[0] ?? ""),
            (Wrapper.fuses.parentCannotControl | topBit) >>> 0,
            parent?.expiry ?? 0n
          ]
        })
      })

      const data = yield* Wrapper.getFuses({ name }).pipe(Effect.provide(layer))
      const child = yield* Wrapper.getFuses({ name: sub.name }).pipe(Effect.provide(layer))
      // An emancipated child takes a new expiry from its parent, whatever bits it burned.
      const { plan } = yield* Write.send(Wrapper.setChildFuses({ name: sub.name, expiry: parent?.expiry ?? 0n })).pipe(
        Effect.provide(layer)
      )

      assert.strictEqual(data?.unknownFuses, 128)
      assert.deepStrictEqual(data?.burned, ["cannotUnwrap", "parentCannotControl", "isDotEth"])
      assert.deepInclude(child, { unknownFuses: topBit, burned: ["parentCannotControl"] })
      assert.deepStrictEqual(childFusesOf(plan), { fuses: 0, expiry: parent?.expiry ?? 0n })
    }), { meta: { cases: ["W16", "W40"] } })

  it.effect(
    "burns owner fuses on an emancipated name, and refuses the ones the NameWrapper would",
    () =>
      Effect.gen(function*() {
        const alice = yield* signerOn(Accounts.alice)
        const bob = yield* signerOn(Accounts.bob)
        const { l1 } = alice
        const ids = [
          "v1.wrapped.locked",
          "v1.wrapped.locked.cannot-burn-fuses",
          "v1.wrapped",
          "v1.wrapped.sub",
          "v1.wrapped.expired"
        ]
        const [locked, frozen, plain, sub, expired] = yield* Effect.forEach(ids, l1.fixtures.byId)

        const reasons = yield* Effect.all([
          reasonOf(Wrapper.setFuses({ name: frozen?.name ?? "", fuses: ["cannotSetTtl"] })),
          reasonOf(Wrapper.setFuses({ name: plain?.name ?? "", fuses: ["cannotTransfer"] })),
          reasonOf(Wrapper.setFuses({ name: locked?.name ?? "", fuses: ["parentCannotControl"] })),
          reasonOf(Wrapper.setFuses({ name: expired?.name ?? "", fuses: ["cannotUnwrap"] }))
        ]).pipe(Effect.provide(alice.layer))
        const child = yield* reasonOf(Wrapper.setFuses({ name: sub?.name ?? "", fuses: ["cannotUnwrap"] })).pipe(
          Effect.provide(bob.layer)
        )
        const reverted = yield* revertOf([{
          to: l1.ensV1.nameWrapper.address,
          data: encodeFunctionData({
            abi: Abis.v1.nameWrapper,
            functionName: "setFuses",
            args: [frozen?.node ?? "0x", Wrapper.fuses.cannotSetTtl]
          })
        }]).pipe(Effect.provide(alice.layer))
        yield* Write.send(Wrapper.setFuses({ name: locked?.name ?? "", fuses: ["cannotSetTtl"] })).pipe(
          Effect.provide(alice.layer)
        )
        const data = yield* Wrapper.getFuses({ name: locked?.name ?? "" }).pipe(Effect.provide(alice.layer))

        assert.deepStrictEqual(reasons, ["FuseBurned", "InvalidFuses", "InvalidFuses", "NameExpired"])
        assert.strictEqual(child, "InvalidFuses")
        assert.strictEqual(reverted?.reason._tag, "FuseBurned")
        assert.isTrue(data !== null && Wrapper.hasFuse(data.fuses, ["cannotUnwrap", "cannotSetTtl"]))
      }),
    { meta: { cases: ["W02", "W17"] } }
  )

  it.effect(
    "emancipates a subname until its parent's expiry, and refuses it under an unlocked parent",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const sub = yield* l1.fixtures.byId("v1.wrapped.sub")
        const unlocked = yield* l1.fixtures.byId("wrapper.sub.unlocked-parent")

        const refused = yield* reasonOf(
          Wrapper.setChildFuses({ name: unlocked.name, fuses: ["parentCannotControl"] })
        )
          .pipe(Effect.provide(layer))
        const reverted = yield* revertOf([{
          to: l1.ensV1.nameWrapper.address,
          data: encodeFunctionData({
            abi: Abis.v1.nameWrapper,
            functionName: "setChildFuses",
            args: [namehash("w-plain.eth"), labelhash("free"), Wrapper.fuses.parentCannotControl, 0n]
          })
        }]).pipe(Effect.provide(layer))
        yield* Write.send(Wrapper.setChildFuses({ name: sub.name, fuses: ["parentCannotControl"] })).pipe(
          Effect.provide(layer)
        )
        const [child, parent] = yield* Effect.forEach(
          [sub.name, "w-parent.eth"],
          (name) => Wrapper.getFuses({ name })
        ).pipe(Effect.provide(layer))

        assert.strictEqual(refused, "InvalidFuses")
        assert.strictEqual(reverted?.reason._tag, "FuseBurned")
        assert.deepStrictEqual(child?.burned, ["parentCannotControl"])
        assert.strictEqual(child?.expiry, parent?.expiry)
      }),
    { meta: { cases: ["W02"] } }
  )

  it.effect(
    "extends a locked subname's expiry, capped at its parent's, and refuses it more fuses",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("wrapper.sub.short-locked")
        const parent = yield* Wrapper.getFuses({ name: "w-parent.eth" }).pipe(Effect.provide(layer))
        const parentExpiry = parent?.expiry ?? 0n

        const refused = yield* reasonOf(Wrapper.setChildFuses({ name, fuses: ["cannotSetTtl"] })).pipe(
          Effect.provide(layer)
        )
        const { plan } = yield* Write.send(Wrapper.setChildFuses({ name, expiry: parentExpiry + days(30n) })).pipe(
          Effect.provide(layer)
        )
        const data = yield* Wrapper.getFuses({ name }).pipe(Effect.provide(layer))

        assert.strictEqual(refused, "FuseBurned")
        assert.deepStrictEqual(childFusesOf(plan), { fuses: 0, expiry: parentExpiry })
        assert.strictEqual(data?.expiry, parentExpiry)
      }),
    { meta: { cases: ["W03", "W06"] } }
  )

  it.effect(
    "burns fuses on an expired parent-controlled subname only with a later expiry",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v1.wrapped.sub.expired")
        const parent = yield* Wrapper.getFuses({ name: "w-parent.eth" }).pipe(Effect.provide(layer))

        const refused = yield* reasonOf(Wrapper.setChildFuses({ name, fuses: ["canExtendExpiry"] })).pipe(
          Effect.provide(layer)
        )
        yield* Write.send(Wrapper.setChildFuses({ name, fuses: ["canExtendExpiry"], expiry: parent?.expiry ?? 0n }))
          .pipe(
            Effect.provide(layer)
          )
        const data = yield* Wrapper.getFuses({ name }).pipe(Effect.provide(layer))

        assert.strictEqual(refused, "InvalidExpiry")
        assert.deepInclude(data, { owner: Accounts.bob.address, burned: ["canExtendExpiry"] })
      }),
    { meta: { cases: ["W01"] } }
  )

  it.effect(
    "lets a holder extend its own expiry only once its parent burned canExtendExpiry",
    () =>
      Effect.gen(function*() {
        const alice = yield* signerOn(Accounts.alice)
        const bob = yield* signerOn(Accounts.bob)
        const { name } = yield* alice.l1.fixtures.byId("v1.wrapped.sub.expired")
        const parent = yield* Wrapper.getFuses({ name: "w-parent.eth" }).pipe(Effect.provide(alice.layer))
        const { timestamp } = yield* alice.l1.use((client) => client.getBlock())

        const refused = yield* reasonOf(Subname.update({ name, expiry: parent?.expiry ?? 0n })).pipe(
          Effect.provide(bob.layer)
        )
        yield* Write.send(
          Wrapper.setChildFuses({
            name,
            fuses: ["parentCannotControl", "canExtendExpiry"],
            expiry: timestamp + days(30n)
          })
        ).pipe(Effect.provide(alice.layer))
        yield* Write.send(Subname.update({ name, expiry: parent?.expiry ?? 0n })).pipe(Effect.provide(bob.layer))
        const data = yield* Wrapper.getFuses({ name }).pipe(Effect.provide(alice.layer))

        assert.strictEqual(refused, "FuseBurned")
        assert.strictEqual(data?.expiry, parent?.expiry)
        assert.deepStrictEqual(data?.burned, ["parentCannotControl", "canExtendExpiry"])
      }),
    { meta: { cases: ["W14"] } }
  )

  it.effect(
    "refuses child fuses on a .eth name, and decodes extendExpiry by its own owner",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v1.wrapped")

        const refused = yield* reasonOf(Wrapper.setChildFuses({ name, fuses: ["cannotUnwrap"] })).pipe(
          Effect.provide(layer)
        )
        const reverted = yield* revertOf([{
          to: l1.ensV1.nameWrapper.address,
          data: encodeFunctionData({
            abi: Abis.v1.nameWrapper,
            functionName: "extendExpiry",
            args: [namehash("eth"), labelhash("w-plain"), 2n ** 63n]
          })
        }]).pipe(Effect.provide(layer))

        assert.strictEqual(refused, "UnsupportedProtocol")
        assert.strictEqual(reverted?.reason._tag, "FuseBurned")
      }),
    { meta: { cases: ["W15"] } }
  )

  it.effect(
    "syncs a desynced name's NameWrapper expiry with its registrar's, for any sender",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.carol)
        const { name, facts } = yield* l1.fixtures.byId("v1.wrapped.desynced")
        const plain = yield* l1.fixtures.byId("v1.unwrapped")
        const sub = yield* l1.fixtures.byId("v1.wrapped.sub")

        const before = yield* Wrapper.getFuses({ name }).pipe(Effect.provide(layer))
        const change = Permission.check({ name, account: Accounts.alice.address, operation: "setResolver" })
        const locked = yield* change.pipe(Effect.provide(layer))
        const refused = yield* Effect.all([
          reasonOf(Wrapper.sync({ names: [plain.name] })),
          reasonOf(Wrapper.sync({ names: [sub.name] }))
        ]).pipe(Effect.provide(layer))
        yield* Write.send(Wrapper.sync({ names: [name] })).pipe(Effect.provide(layer))
        const after = yield* Wrapper.getFuses({ name }).pipe(Effect.provide(layer))
        const unlocked = yield* change.pipe(Effect.provide(layer))

        assert.isFalse(locked.allowed)
        assert.include(locked.detail, "Wrapper.sync")
        assert.isTrue(unlocked.allowed)
        assert.deepInclude(before, { owner: null, expiry: BigInt(String(facts["wrapperExpiry"])) })
        assert.deepStrictEqual(refused, ["NameNotWrapped", "InvalidName"])
        assert.deepInclude(after, {
          owner: Accounts.alice.address,
          expiry: BigInt(String(facts["registrarExpiry"])) + days(90n)
        })
      }),
    { meta: { cases: ["O08"] } }
  )
})
