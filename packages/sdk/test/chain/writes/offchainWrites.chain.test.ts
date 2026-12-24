import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Records, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { ChainClock } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { type Address, concat, encodeFunctionData, namehash } from "viem"

import { signerOn } from "./writes.test-utils.ts"

// The ERC-7884 resolver's gateway stores texts, addresses and content hashes.
const records = { texts: { "com.ensforge.note": "written by ensforge" }, addresses: { eth: Accounts.carol.address } }

DevnetTest.layer(Mainnet, { isolate: true })("ERC-7884 record writes on the Mainnet devnet", (it) => {
  it.effect(
    "signs the records for the resolver's gateway, and reads them back through CCIP-Read",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("resolver.offchain-database")

        const { sent, read } = yield* Effect.gen(function*() {
          const sent = yield* Write.send(Records.set({ name, ...records }))
          const read = yield* Records.get({ name, texts: ["com.ensforge.note"], addresses: ["eth"] })

          return { sent, read }
        }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(sent.hashes, [])
        assert.strictEqual(
          sent.plan.steps[0]?.offchain?.domain.verifyingContract,
          l1.mocks.resolvers.offchainDatabase.address
        )
        assert.deepStrictEqual(read.texts, records.texts)
        assert.deepStrictEqual(read.addresses, records.addresses)
      }),
    { meta: { cases: ["R34"] } }
  )

  it.effect("fails with the gateway's refusal when the signer does not own the name", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.bob)
      const { name } = yield* l1.fixtures.byId("resolver.offchain-database")

      const error = yield* Effect.flip(Write.send(Records.set({ name, ...records }))).pipe(Effect.provide(layer))

      assert.deepInclude(error.reason, { _tag: "OffchainWriteFailed", status: 401 })
    }))

  it.effect("sends a plan prepared before its signed message would expire with a fresh message", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.alice)
      const { name } = yield* l1.fixtures.byId("resolver.offchain-database")

      const read = yield* Effect.gen(function*() {
        const plan = yield* Write.prepare(Records.set({ name, ...records }))
        // The resolver's messages are valid for 600 seconds.
        yield* ChainClock.advance(Mainnet, "1 hour")
        yield* Write.send(plan)

        return yield* Records.getText({ name, key: "com.ensforge.note" })
      }).pipe(Effect.provide(layer))

      assert.strictEqual(read, "written by ensforge")
    }))

  it.effect("fails with the gateway's status when the gateway fails", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.alice)
      const { name } = yield* l1.fixtures.byId("resolver.offchain-database")
      yield* l1.gateways.override("offchainDatabase", "fail")

      const error = yield* Effect.flip(Write.send(Records.set({ name, ...records }))).pipe(Effect.provide(layer))

      assert.deepInclude(error.reason, { _tag: "OffchainWriteFailed", status: 500 })
      assert.isTrue(error.isRetryable)
    }))

  it.effect("refuses to sign for another resolver than the one the name uses", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.alice)
      const { name } = yield* l1.fixtures.byId("records.v1")
      const forwarder: Address = "0x0000000000000000000000000000000000007884"
      // Forwards every call to the gateway's resolver and answers what it answers, reverts included: the write it
      // names is for that resolver, not for this one.
      const target = l1.mocks.resolvers.offchainDatabase.address
      yield* l1.use((client) =>
        client.setCode({
          address: forwarder,
          bytecode: concat([
            "0x3660006000376000600036600073",
            target,
            "0x5afa3d600060003e6031573d6000fd5b3d6000f3"
          ])
        })
      )
      yield* l1.send({
        account: Accounts.alice,
        to: l1.ensV1.registry.address,
        data: encodeFunctionData({
          abi: Abis.v1.ensRegistry,
          functionName: "setResolver",
          args: [namehash(name), forwarder]
        })
      })

      const error = yield* Effect.flip(Write.prepare(Records.set({ name, ...records }))).pipe(Effect.provide(layer))

      assert.deepInclude(error.reason, { _tag: "ResolverOffchain", storage: "gateway" })
    }))
})
