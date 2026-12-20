import { assert } from "@effect/vitest"
import { Abis, Fuses } from "@ensforge/contracts"
import { Subname, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, hexToBigInt, labelhash, namehash, zeroAddress } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { subnameSigner, v1Record } from "./subname.test-utils.ts"

const codes = (plan: { readonly warnings: ReadonlyArray<{ readonly code: string }> }) =>
  plan.warnings.map((warning) => warning.code)

DevnetTest.layer(Mainnet)("Subname.remove on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "removes an unwrapped subname of a wrapped parent by wrapping and deleting it in one bundle",
      () =>
        Effect.gen(function*() {
          const { l1, layer, requests } = yield* subnameSigner(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v1.unwrapped.sub.wrapped-parent")

          const { plan } = yield* Write.send(Subname.remove({ name })).pipe(Effect.provide(layer))
          const record = yield* v1Record(name)

          assert.deepStrictEqual(plan.steps.map((step) => [step.calls.length, step.atomic]), [[2, true]])
          assert.deepStrictEqual(codes(plan), ["SUBNAMES_UNCHECKED"])
          assert.deepStrictEqual(requests.filter((method) => method === "wallet_sendCalls"), ["wallet_sendCalls"])
          assert.strictEqual(record.registryOwner, zeroAddress)
          assert.strictEqual(record.resolver, zeroAddress)
        }),
      { meta: { cases: ["O11"] } }
    )

    it.effect("never sends wrap-then-delete as separate transactions", () =>
      Effect.gen(function*() {
        const { l1, layer, requests } = yield* subnameSigner(accounts.alice, { atomic: false })
        const { name } = yield* l1.fixtures.byId("v1.unwrapped.sub.wrapped-parent")

        const error = yield* Effect.flip(Write.send(Subname.remove({ name })).pipe(Effect.provide(layer)))
        const record = yield* v1Record(name)

        assert.strictEqual(error.reason._tag, "WalletBatchUnsupported")
        assert.notInclude(requests, "eth_sendTransaction")
        assert.strictEqual(record.registryOwner, accounts.bob.address)
        assert.strictEqual(record.wrapper.owner, zeroAddress)
      }))

    it.effect(
      "lets an unwrapped parent remove a wrapped subname, stranding its token",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v1.wrapped.sub.unwrapped-parent")

          const { plan } = yield* Write.send(Subname.remove({ name, allowOrphanedSubnames: true }))
            .pipe(Effect.provide(layer))
          const record = yield* v1Record(name)

          assert.deepStrictEqual(codes(plan), ["WRAPPER_TOKEN_STRANDED"])
          assert.strictEqual(record.registryOwner, zeroAddress)
          assert.strictEqual(record.wrapper.owner, accounts.bob.address)
        }),
      { meta: { cases: ["O09", "O10"] } }
    )

    it.effect(
      "removes an emancipated subname as its holder and refuses its parent before signing",
      () =>
        Effect.gen(function*() {
          const alice = yield* subnameSigner(accounts.alice)
          const bob = yield* subnameSigner(accounts.bob)
          const { name } = yield* alice.l1.fixtures.byId("v1.wrapped.sub.emancipated")

          const refused = yield* Effect.flip(Write.prepare(Subname.remove({ name })).pipe(Effect.provide(alice.layer)))
          yield* Write.send(Subname.remove({ name })).pipe(Effect.provide(bob.layer))
          const record = yield* v1Record(name)

          assert.strictEqual(refused._tag, "AuthorizationError")
          assert.strictEqual(refused.reason._tag, "FuseBurned")
          assert.strictEqual(record.registryOwner, zeroAddress)
        }),
      { meta: { cases: ["M:A10", "A08", "M:D8"] } }
    )

    it.effect(
      "lets an operator of the holder remove a subname, and refuses its holder once cannotUnwrap is burned",
      () =>
        Effect.gen(function*() {
          const bob = yield* subnameSigner(accounts.bob)
          const operator = yield* subnameSigner(accounts.operator)
          const emancipated = yield* bob.l1.fixtures.byId("v1.wrapped.sub.emancipated")
          const locked = yield* bob.l1.fixtures.byId("v1.wrapped.sub.locked")
          yield* bob.l1.send({
            account: accounts.bob,
            to: bob.l1.ensV1.nameWrapper.address,
            data: encodeFunctionData({
              abi: Abis.v1.nameWrapper,
              functionName: "setApprovalForAll",
              args: [accounts.operator.address, true]
            })
          })

          const refused = yield* Effect.flip(Write.prepare(Subname.remove({ name: locked.name })))
            .pipe(Effect.provide(bob.layer))
          yield* Write.send(Subname.remove({ name: emancipated.name })).pipe(Effect.provide(operator.layer))
          const record = yield* v1Record(emancipated.name)

          assert.strictEqual(refused.reason._tag, "FuseBurned")
          assert.strictEqual(record.registryOwner, zeroAddress)
        }),
      { meta: { cases: ["W22", "M:D4"] } }
    )

    it.effect(
      "removes an expired emancipated subname only from its parent",
      () =>
        Effect.gen(function*() {
          const alice = yield* subnameSigner(accounts.alice)
          const bob = yield* subnameSigner(accounts.bob)
          const { name } = yield* alice.l1.fixtures.byId("v1.wrapped.sub.expired-emancipated")

          const refused = yield* Effect.flip(Write.prepare(Subname.remove({ name })).pipe(Effect.provide(bob.layer)))
          yield* Write.send(Subname.remove({ name })).pipe(Effect.provide(alice.layer))
          const record = yield* v1Record(name)

          assert.strictEqual(refused.reason._tag, "NotOwner")
          assert.strictEqual(record.registryOwner, zeroAddress)
        }),
      { meta: { cases: ["W05", "A08"] } }
    )

    it.effect(
      "removes a subname known by its hash with the label the NameWrapper recorded",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v1.wrapped.sub")
          const hashed = `[${labelhash(name.split(".")[0] ?? "").slice(2)}].${name.split(".").slice(1).join(".")}`

          const { plan } = yield* Write.send(Subname.remove({ name: hashed })).pipe(Effect.provide(layer))
          const record = yield* v1Record(name)

          assert.isTrue(plan.calls[0]?.data.includes(Buffer.from("controlled").toString("hex")))
          assert.strictEqual(record.registryOwner, zeroAddress)
        }),
      { meta: { cases: ["H10", "M:A9"] } }
    )

    it.effect(
      "unregisters an ENSv2 subname as the admin of its registry",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          // Alice holds every role at the root of the registry `deep.sub.v2-parent.eth` is in; bob holds the name.
          const { name } = yield* l1.fixtures.byId("v2.subnames")

          yield* Write.send(Subname.remove({ name })).pipe(Effect.provide(layer))
          const refused = yield* Effect.flip(Write.prepare(Subname.remove({ name })).pipe(Effect.provide(layer)))

          assert.strictEqual(refused.reason._tag, "NameNotRegistered")
        }),
      { meta: { cases: ["M:A18"] } }
    )

    it.effect("decodes the NameWrapper's OperationProhibited when the subname is emancipated after planning", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(accounts.alice)
        const { name, facts } = yield* l1.fixtures.byId("v1.wrapped.sub")
        const parent = String(facts["parent"])
        const plan = yield* Write.prepare(Subname.remove({ name })).pipe(Effect.provide(layer))
        const [, , expiry] = yield* l1.use((client) =>
          client.readContract({
            address: l1.ensV1.nameWrapper.address,
            abi: Abis.v1.nameWrapper,
            functionName: "getData",
            args: [hexToBigInt(namehash(parent))]
          })
        )
        yield* l1.send({
          account: accounts.alice,
          to: l1.ensV1.nameWrapper.address,
          data: encodeFunctionData({
            abi: Abis.v1.nameWrapper,
            functionName: "setChildFuses",
            args: [namehash(parent), labelhash(name.split(".")[0] ?? ""), Fuses.nameWrapper.parentCannotControl, expiry]
          })
        })

        const error = yield* Effect.flip(Write.send(plan).pipe(Effect.provide(layer)))

        assert.strictEqual(error._tag, "AuthorizationError")
        assert.strictEqual(error.reason._tag, "FuseBurned")
      }))
  })
})
