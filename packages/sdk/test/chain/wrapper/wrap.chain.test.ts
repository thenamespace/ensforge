import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import type { Wrapper as Wrappers } from "@ensforge/sdk"
import { Name, Wrapper, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, hexToBigInt, labelhash, namehash, zeroAddress } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "../writes/writes.test-utils.ts"

// The error a simulation of `calls`, sent by the layer's account, decodes from its revert.
const revertOf = (calls: ReadonlyArray<{ readonly to: Address; readonly data: `0x${string}` }>) =>
  Effect.map(Write.simulate(Write.fromCalls({ calls })), (simulation) => simulation.steps[0]?.error)

const wrapEth2ld = (label: string, owner: Address) =>
  encodeFunctionData({ abi: Abis.v1.nameWrapper, functionName: "wrapETH2LD", args: [label, owner, 0, zeroAddress] })

DevnetTest.layer(Mainnet)("Wrapper.wrap and Wrapper.unwrap on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "wraps a .eth name in one registrar call for a registrar operator, keeping its registrant as the holder",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.operator)
          const { facts } = yield* l1.fixtures.byId("account.v1-operator")
          const name = String(facts["name"])

          const { plan } = yield* Write.send(Wrapper.wrap({ name, fuses: ["cannotUnwrap"] })).pipe(
            Effect.provide(layer)
          )
          const data = yield* Wrapper.getFuses({ name }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(plan.calls.map((call) => call.to), [l1.ensV1.baseRegistrar.address])
          assert.strictEqual(data?.owner, accounts.alice.address)
          assert.deepStrictEqual(data?.burned, ["cannotUnwrap", "parentCannotControl", "isDotEth"])
        }),
      { meta: { cases: ["M:D4"] } }
    )

    it.effect(
      "refuses a registry owner who is not the registrant, and decodes the NameWrapper's Unauthorised",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.bob)
          const { name } = yield* l1.fixtures.byId("v1.unwrapped.manager")

          const refused = yield* Effect.flip(Write.prepare(Wrapper.wrap({ name }))).pipe(Effect.provide(layer))
          const reverted = yield* revertOf([{
            to: l1.ensV1.nameWrapper.address,
            data: wrapEth2ld("v1-managed", accounts.bob.address)
          }]).pipe(Effect.provide(layer))

          assert.strictEqual(refused._tag, "AuthorizationError")
          assert.strictEqual(refused.reason._tag, "NotOwner")
          assert.strictEqual(reverted?.reason._tag, "NotOwner")
        }),
      { meta: { cases: ["W19"] } }
    )

    it.effect(
      "wraps for an account the registrant approved for the token, which wrapETH2LD refuses with Unauthorised",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.approved)
          const { name } = yield* l1.fixtures.byId("v1.unwrapped")
          yield* l1.send({
            account: accounts.alice,
            to: l1.ensV1.baseRegistrar.address,
            data: encodeFunctionData({
              abi: Abis.v1.baseRegistrar,
              functionName: "approve",
              args: [accounts.approved.address, hexToBigInt(labelhash("v1-plain"))]
            })
          })

          const reverted = yield* revertOf([{
            to: l1.ensV1.nameWrapper.address,
            data: wrapEth2ld("v1-plain", accounts.approved.address)
          }]).pipe(Effect.provide(layer))
          yield* Write.send(Wrapper.wrap({ name })).pipe(Effect.provide(layer))
          const data = yield* Wrapper.getFuses({ name }).pipe(Effect.provide(layer))

          assert.strictEqual(reverted?.reason._tag, "NotOwner")
          assert.strictEqual(data?.owner, accounts.alice.address)
        }),
      { meta: { cases: ["W20"] } }
    )

    it.effect(
      "approves the NameWrapper for a subname's registry owner, and refuses her registry operator until she has",
      () =>
        Effect.gen(function*() {
          const alice = yield* signerOn(accounts.alice)
          const operator = yield* signerOn(accounts.operator)
          const { name } = yield* alice.l1.fixtures.byId("wrapper.unwrapped-sub")

          const refused = yield* Effect.flip(Write.prepare(Wrapper.wrap({ name }))).pipe(
            Effect.provide(operator.layer)
          )
          const { plan } = yield* Write.send(Wrapper.wrap({ name })).pipe(Effect.provide(alice.layer))
          const data = yield* Wrapper.getFuses({ name }).pipe(Effect.provide(alice.layer))

          assert.strictEqual(refused.reason._tag, "NotApproved")
          assert.deepStrictEqual(plan.steps.map((step) => step.id), ["approve", "wrap"])
          assert.deepInclude(data, { owner: accounts.alice.address, fuses: 0 })
        }),
      { meta: { cases: ["M:D4"] } }
    )

    it.effect(
      "refuses a wrapped name, fuses on a subname, and fuses the NameWrapper would refuse, before signing",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const wrapped = yield* l1.fixtures.byId("v1.wrapped")
          const plain = yield* l1.fixtures.byId("v1.unwrapped")
          const sub = yield* l1.fixtures.byId("wrapper.unwrapped-sub")
          const refusal = (options: Wrappers.wrap.Options) =>
            Effect.map(Effect.flip(Write.prepare(Wrapper.wrap(options))), (error) => error.reason._tag)

          const reasons = yield* Effect.all([
            refusal({ name: wrapped.name }),
            refusal({ name: sub.name, fuses: ["cannotUnwrap"] }),
            refusal({ name: plain.name, fuses: ["canExtendExpiry"] }),
            refusal({ name: plain.name, fuses: ["cannotTransfer"] })
          ]).pipe(Effect.provide(layer))

          assert.deepStrictEqual(reasons, ["NameWrapped", "InvalidArgument", "InvalidFuses", "InvalidFuses"])
        }),
      { meta: { cases: ["W17"] } }
    )

    it.effect(
      "unwraps a .eth name for its holder when an operator sends it",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.operator)
          const { name } = yield* l1.fixtures.byId("v1.wrapped")
          yield* l1.send({
            account: accounts.alice,
            to: l1.ensV1.nameWrapper.address,
            data: encodeFunctionData({
              abi: Abis.v1.nameWrapper,
              functionName: "setApprovalForAll",
              args: [accounts.operator.address, true]
            })
          })

          yield* Write.send(Wrapper.unwrap({ name })).pipe(Effect.provide(layer))
          const state = yield* Name.get({ name }).pipe(Effect.provide(layer))
          const data = yield* Wrapper.getFuses({ name }).pipe(Effect.provide(layer))

          assert.deepInclude(state, {
            wrapped: false,
            owner: accounts.alice.address,
            manager: accounts.alice.address
          })
          assert.isNull(data)
        }),
      { meta: { cases: ["M:D4"] } }
    )

    it.effect(
      "unwraps a subname to its holder, refuses a locked name, and decodes the NameWrapper's unwrap refusals",
      () =>
        Effect.gen(function*() {
          const bob = yield* signerOn(accounts.bob)
          const alice = yield* signerOn(accounts.alice)
          const { name } = yield* bob.l1.fixtures.byId("v1.wrapped.sub")
          const locked = yield* bob.l1.fixtures.byId("v1.wrapped.locked")
          const nameWrapper = bob.l1.ensV1.nameWrapper.address

          const burned = yield* Effect.flip(Write.prepare(Wrapper.unwrap({ name: locked.name }))).pipe(
            Effect.provide(alice.layer)
          )
          const toWrapper = yield* Effect.flip(Write.prepare(Wrapper.unwrap({ name, owner: nameWrapper }))).pipe(
            Effect.provide(bob.layer)
          )
          const reverted = yield* Effect.all([
            revertOf([{
              to: nameWrapper,
              data: encodeFunctionData({
                abi: Abis.v1.nameWrapper,
                functionName: "unwrapETH2LD",
                args: [labelhash("w-plain"), nameWrapper, accounts.alice.address]
              })
            }]),
            revertOf([{
              to: nameWrapper,
              data: encodeFunctionData({
                abi: Abis.v1.nameWrapper,
                functionName: "unwrap",
                args: [namehash("eth"), labelhash("w-plain"), accounts.alice.address]
              })
            }])
          ]).pipe(Effect.provide(alice.layer))
          yield* Write.send(Wrapper.unwrap({ name })).pipe(Effect.provide(bob.layer))
          const state = yield* Name.get({ name }).pipe(Effect.provide(bob.layer))

          assert.strictEqual(burned.reason._tag, "FuseBurned")
          assert.strictEqual(toWrapper.reason._tag, "InvalidAddress")
          assert.deepStrictEqual(reverted.map((error) => error?.reason._tag), ["InvalidAddress", "UnsupportedProtocol"])
          assert.deepInclude(state, { wrapped: false, owner: accounts.bob.address })
        }),
      { meta: { cases: ["W22"] } }
    )
  })
})
