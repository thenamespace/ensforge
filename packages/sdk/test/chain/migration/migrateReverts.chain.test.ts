import { assert } from "@effect/vitest"
import { Abis, Fuses } from "@ensforge/contracts"
import type { Plan } from "@ensforge/sdk"
import { Migration, Name, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import {
  type Address,
  bytesToHex,
  encodeAbiParameters,
  encodeFunctionData,
  type Hex,
  hexToBigInt,
  namehash,
  zeroAddress
} from "viem"
import { packetToBytes } from "viem/ens"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "../writes/writes.test-utils.ts"

// The error tag and reason a failed effect ends with.
const reasonOf = <A, E extends { readonly _tag: string; readonly reason?: { readonly _tag: string } }, R>(
  effect: Effect.Effect<A, E, R>
) => Effect.map(Effect.flip(effect), (error) => `${error._tag}.${error.reason?._tag}`)

// What a simulation of `calls`, sent by the layer's account, decodes from its revert.
const simulatedReason = (calls: ReadonlyArray<Plan.Call>) =>
  Effect.map(
    Write.simulate(Write.fromCalls({ calls })),
    (simulation) => {
      const error = simulation.steps[0]?.error

      return `${error?._tag}.${error?.reason._tag}`
    }
  )

// `LibMigration.Data` of `name`'s first label for `owner`.
const data = (name: string, owner: Address) => ({
  label: name.slice(0, name.indexOf(".")),
  owner,
  subregistry: zeroAddress,
  resolver: zeroAddress
})

const helperCall = (
  helper: Address,
  args: Parameters<typeof encodeFunctionData<typeof Abis.v2.migrationHelper, "migrate">>[0]["args"]
): Plan.Call => ({
  to: helper,
  data: encodeFunctionData({ abi: Abis.v2.migrationHelper, functionName: "migrate", args }),
  value: 0n
})

DevnetTest.layer(Mainnet)("Migration.migrate reverts on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "decodes the controller errors of a migration plan that no longer fits its name",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v1.wrapped")
          const plan = yield* Write.prepare(Migration.migrate({ names: name, resolver: "keep" }))
            .pipe(Effect.provide(layer))
          // A name no fuse locks cannot enter through the locked controller: the plan's transfer is redirected to it.
          const unlocked = l1.ensV2.unlockedMigrationController.address.slice(2).toLowerCase()
          const locked = l1.ensV2.lockedMigrationController.address.slice(2).toLowerCase()
          const steps = plan.steps.map((step) => ({
            ...step,
            calls: step.calls.map((call) => ({ ...call, data: call.data.replace(unlocked, locked) as Hex }))
          }))

          const redirected = yield* reasonOf(
            Write.send({ ...plan, steps, calls: steps.flatMap((step) => step.calls) })
          ).pipe(Effect.provide(layer))
          // Locked after the plan sent it to the unlocked controller.
          yield* l1.send({
            account: accounts.alice,
            to: l1.ensV1.nameWrapper.address,
            data: encodeFunctionData({
              abi: Abis.v1.nameWrapper,
              functionName: "setFuses",
              args: [namehash(name), Fuses.nameWrapper.cannotUnwrap]
            })
          })
          const stale = yield* reasonOf(Write.send(plan)).pipe(Effect.provide(layer))

          assert.strictEqual(redirected, "NameError.NameNotLocked")
          assert.strictEqual(stale, "NameError.NameLocked")
        }),
      { meta: { cases: ["M04"] } }
    )

    it.effect(
      "decodes the error a migration controller returns through the NameWrapper for a name never premigrated",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v1.unwrapped")
          const label = name.slice(0, -".eth".length)
          // The NameWrapper still wraps a name ENSv2 holds no reservation for.
          yield* l1.send({
            account: accounts.alice,
            to: l1.ensV1.baseRegistrar.address,
            data: encodeFunctionData({
              abi: Abis.v1.baseRegistrar,
              functionName: "setApprovalForAll",
              args: [l1.ensV1.nameWrapper.address, true]
            })
          })
          yield* l1.send({
            account: accounts.alice,
            to: l1.ensV1.nameWrapper.address,
            data: encodeFunctionData({
              abi: Abis.v1.nameWrapper,
              functionName: "wrapETH2LD",
              args: [label, accounts.alice.address, 0, zeroAddress]
            })
          })

          const reason = yield* simulatedReason([{
            to: l1.ensV1.nameWrapper.address,
            data: encodeFunctionData({
              abi: Abis.v1.nameWrapper,
              functionName: "safeTransferFrom",
              args: [
                accounts.alice.address,
                l1.ensV2.unlockedMigrationController.address,
                hexToBigInt(namehash(name)),
                1n,
                encodeAbiParameters(
                  [{
                    type: "tuple",
                    components: [
                      { name: "label", type: "string" },
                      { name: "owner", type: "address" },
                      { name: "subregistry", type: "address" },
                      { name: "resolver", type: "address" }
                    ]
                  }],
                  [data(name, accounts.alice.address)]
                )
              ]
            }),
            value: 0n
          }]).pipe(Effect.provide(layer))

          assert.strictEqual(reason, "AuthorizationError.MissingRoles")
        }),
      { meta: { cases: ["M05"] } }
    )

    it.effect(
      "decodes MigrationHelper's reverts: wrapped owner mismatch, parent not migrated, operator not approved",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const bob = yield* signerOn(accounts.bob)
          const helper = l1.ensV2.migrationHelper.address
          const plain = (yield* l1.fixtures.byId("v1.wrapped")).name
          const locked = (yield* l1.fixtures.byId("v1.wrapped.locked")).name

          const notApproved = yield* simulatedReason([
            helperCall(helper, [[], [[data(plain, accounts.bob.address)]], [], []])
          ]).pipe(Effect.provide(bob.layer))
          const parentNotMigrated = yield* simulatedReason([
            helperCall(helper, [[], [], [], [{ parentName: bytesToHex(packetToBytes(locked)), groups: [] }]])
          ]).pipe(Effect.provide(layer))
          // One group moves one owner's names: bob lets alice move his, which is no reason to mix them with hers.
          yield* l1.send({
            account: accounts.alice,
            to: l1.ensV1.nameWrapper.address,
            data: encodeFunctionData({
              abi: Abis.v1.nameWrapper,
              functionName: "safeTransferFrom",
              args: [accounts.alice.address, accounts.bob.address, hexToBigInt(namehash(plain)), 1n, "0x"]
            })
          })
          yield* l1.send({
            account: accounts.bob,
            to: l1.ensV1.nameWrapper.address,
            data: encodeFunctionData({
              abi: Abis.v1.nameWrapper,
              functionName: "setApprovalForAll",
              args: [accounts.alice.address, true]
            })
          })
          const mismatch = yield* simulatedReason([
            helperCall(helper, [
              [],
              [[data(locked, accounts.alice.address), data(plain, accounts.alice.address)]],
              [],
              []
            ])
          ]).pipe(Effect.provide(layer))

          assert.strictEqual(notApproved, "AuthorizationError.NotApproved")
          assert.strictEqual(parentNotMigrated, "NameError.ParentNotMigrated")
          assert.strictEqual(mismatch, "AuthorizationError.NotOwner")
        }),
      { meta: { cases: ["M11"] } }
    )

    it.effect(
      "fails typed when a token approval is revoked between the steps of a migration",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.operator)
          const { name } = yield* l1.fixtures.byId("v1.unwrapped.manager")
          // Alice lets the operator move her registrar tokens.
          yield* l1.send({
            account: accounts.alice,
            to: l1.ensV1.baseRegistrar.address,
            data: encodeFunctionData({
              abi: Abis.v1.baseRegistrar,
              functionName: "setApprovalForAll",
              args: [accounts.operator.address, true]
            })
          })
          const plan = yield* Write.prepare(
            Migration.migrate({ names: name, resolver: "new", allowIncompleteRecords: true })
          ).pipe(Effect.provide(layer))
          const setUp = yield* Deferred.make<void>()
          const fiber = yield* Effect.forkChild(
            Write.send(plan, {
              onStep: (event) => {
                if (event.status === "confirmed" && event.step.id === "setup") Deferred.doneUnsafe(setUp, Exit.void)
              }
            }).pipe(Effect.provide(layer))
          )
          yield* Deferred.await(setUp)
          yield* Fiber.interrupt(fiber)
          yield* l1.send({
            account: accounts.alice,
            to: l1.ensV1.baseRegistrar.address,
            data: encodeFunctionData({
              abi: Abis.v1.baseRegistrar,
              functionName: "setApprovalForAll",
              args: [accounts.operator.address, false]
            })
          })

          const reason = yield* reasonOf(Write.resume({ id: plan.id })).pipe(Effect.provide(layer))
          const state = yield* Name.get({ name }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(plan.steps.map((step) => step.id).slice(0, 1), ["setup"])
          assert.strictEqual(reason, "AuthorizationError.NotOwner")
          assert.strictEqual(state.kind, "v1-unwrapped")
        }),
      { meta: { cases: ["M14"] } }
    )
  })
})
