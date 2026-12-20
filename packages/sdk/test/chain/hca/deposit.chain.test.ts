import { assert } from "@effect/vitest"
import { Hca, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "../writes/writes.test-utils.ts"

const amount = 10n ** 16n

DevnetTest.layer(Mainnet)("Hca deposits on the Mainnet devnet's EntryPoint 0.7", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect("deposits for an undeployed HCA, then deploys it to withdraw part of the deposit", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.carol)
        const hca = yield* Hca.predictAddress().pipe(Effect.provide(layer))

        yield* Write.send(Hca.addDeposit({ amount })).pipe(Effect.provide(layer))
        const deposited = yield* Hca.getDeposit().pipe(Effect.provide(layer))
        const bobBefore = yield* l1.use((client) => client.getBalance({ address: accounts.bob.address }))
        const withdrawn = yield* Write.send(Hca.withdrawDeposit({ to: accounts.bob.address, amount: amount / 4n }))
          .pipe(Effect.provide(layer))
        const left = yield* Hca.getDeposit({ address: hca }).pipe(Effect.provide(layer))
        const bobAfter = yield* l1.use((client) => client.getBalance({ address: accounts.bob.address }))
        const account = yield* Hca.get().pipe(Effect.provide(layer))

        assert.strictEqual(deposited, amount)
        assert.deepStrictEqual(withdrawn.plan.deploys, [{ contract: "hca", address: hca }])
        assert.strictEqual(left, amount - amount / 4n)
        assert.strictEqual(bobAfter - bobBefore, amount / 4n)
        assert.isTrue(account.deployed)
      }))

    it.effect("deposits for another address, and withdraws from a deployed HCA without deploying it again", () =>
      Effect.gen(function*() {
        // The `account.hca` fixture deployed alice's HCA.
        const alice = yield* signerOn(accounts.alice)
        const bob = yield* signerOn(accounts.bob)
        const hca = yield* Hca.predictAddress().pipe(Effect.provide(alice.layer))

        yield* Write.send(Hca.addDeposit({ amount, address: hca })).pipe(Effect.provide(bob.layer))
        const withdrawn = yield* Write.send(Hca.withdrawDeposit({ to: accounts.alice.address, amount }))
          .pipe(Effect.provide(alice.layer))
        const left = yield* Hca.getDeposit().pipe(Effect.provide(alice.layer))

        assert.deepStrictEqual(withdrawn.plan.deploys, [])
        assert.strictEqual(withdrawn.plan.calls.length, 1)
        assert.strictEqual(left, 0n)
      }))
  })
})
