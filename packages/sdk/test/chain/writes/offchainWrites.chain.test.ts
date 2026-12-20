import { assert } from "@effect/vitest"
import { Records, Write } from "@ensforge/sdk/effect"
import { ChainClock } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "./writes.test-utils.ts"

// The ERC-7884 resolver's gateway stores texts, addresses and content hashes.
const records = { texts: { "com.ensforge.note": "written by ensforge" }, addresses: { eth: accounts.carol.address } }

DevnetTest.layer(Mainnet)("ERC-7884 record writes on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "signs the records for the resolver's gateway, and reads them back through CCIP-Read",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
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
        const { l1, layer } = yield* signerOn(accounts.bob)
        const { name } = yield* l1.fixtures.byId("resolver.offchain-database")

        const error = yield* Effect.flip(Write.send(Records.set({ name, ...records }))).pipe(Effect.provide(layer))

        assert.deepInclude(error.reason, { _tag: "OffchainWriteFailed", status: 401 })
      }))

    it.effect("sends a plan prepared before its signed message would expire with a fresh message", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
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
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("resolver.offchain-database")
        yield* l1.gateways.override("offchainDatabase", "fail")

        const error = yield* Effect.flip(Write.send(Records.set({ name, ...records }))).pipe(Effect.provide(layer))

        assert.deepInclude(error.reason, { _tag: "OffchainWriteFailed", status: 500 })
        assert.isTrue(error.isRetryable)
      }))
  })
})
