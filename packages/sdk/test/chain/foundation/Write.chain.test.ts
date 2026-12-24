import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Subname, Write } from "@ensforge/sdk/effect"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, http, namehash, zeroAddress } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import { interceptedRpc } from "../writes/writes.test-utils.ts"

// An ensforge client on the devnet's L1 that signs as `account`, with a plan storage of its own per test.
const ensforgeOn = Effect.fnUntraced(function*(account: PrivateKeyAccount = Accounts.alice) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const layer = Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    deployment: DevnetClient.deployment(l1),
    account,
    storage: Plan.memoryStorage()
  })

  return { l1, layer }
})

// Every test writes: each starts from the devnet's baseline.
DevnetTest.layer(Mainnet, { isolate: true })("Write on the Mainnet devnet", (it) => {
  it.effect("simulates, sends and confirms calls, saving progress and reporting each step", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* ensforgeOn()
      const events: Array<string> = []
      const write = Write.fromCalls({
        operation: "Test.setReverseName",
        calls: [{
          to: l1.ensV1.reverseRegistrar.address,
          data: encodeFunctionData({ abi: Abis.v1.reverseRegistrar, functionName: "setName", args: ["alice.eth"] })
        }]
      })

      const result = yield* Write.send(write, { onStep: (event) => events.push(`${event.step.id}:${event.status}`) })
        .pipe(Effect.provide(layer))

      assert.deepStrictEqual(events, ["calls:submitted", "calls:confirmed"])
      assert.deepStrictEqual(result.hashes, [result.hash])
      assert.strictEqual(result.receipts.at(-1)?.status, "success")
    }))

  it.effect("stops before the wallet prompt with the decoded revert", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* ensforgeOn(Accounts.bob)
      const name = yield* l1.fixtures.byId("v2.registered")
      const nonce = yield* l1.use((client) => client.getTransactionCount({ address: Accounts.bob.address }))
      const write = Write.fromCalls({
        calls: [{
          to: l1.ensV2.ethRegistry.address,
          data: encodeFunctionData({
            abi: Abis.v2.permissionedRegistry,
            functionName: "setResolver",
            args: [BigInt(String(name.facts["tokenId"])), zeroAddress]
          })
        }]
      })

      const error = yield* Effect.flip(Write.send(write).pipe(Effect.provide(layer)))
      const after = yield* l1.use((client) => client.getTransactionCount({ address: Accounts.bob.address }))

      assert.strictEqual(error._tag, "AuthorizationError")
      assert.strictEqual(error.reason._tag, "MissingRoles")
      assert.strictEqual(after, nonce)
    }))

  it.effect("resumes a sent plan by confirming its submitted steps instead of sending them again", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* ensforgeOn()
      const write = Write.fromCalls({
        calls: [{
          to: l1.ensV1.reverseRegistrar.address,
          data: encodeFunctionData({ abi: Abis.v1.reverseRegistrar, functionName: "setName", args: ["alice.eth"] })
        }]
      })
      const sent = yield* Write.send(write).pipe(Effect.provide(layer))
      const nonce = yield* l1.use((client) => client.getTransactionCount({ address: Accounts.alice.address }))

      const resumed = yield* Write.resume({ id: sent.plan.id }).pipe(Effect.provide(layer))
      const after = yield* l1.use((client) => client.getTransactionCount({ address: Accounts.alice.address }))

      assert.deepStrictEqual(resumed.hashes, sent.hashes)
      assert.strictEqual(after, nonce)
    }))

  it.effect("does not refuse a call that needs the one before it when the RPC lacks eth_simulateV1", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const layer = Ensforge.layer({
        chain: l1.chain,
        transports: {
          [l1.chainId]: interceptedRpc(l1.rpcUrl, (method) => {
            if (method === "eth_simulateV1") throw Object.assign(new Error("Method not found"), { code: -32601 })
          })
        },
        deployment: DevnetClient.deployment(l1),
        account: Accounts.alice
      })
      // Removing this subname wraps it, then deletes the wrapped one.
      const { name } = yield* l1.fixtures.byId("v1.unwrapped.sub.wrapped-parent")
      const failing = Write.fromCalls({
        calls: [{
          to: l1.ensV1.registry.address,
          data: encodeFunctionData({
            abi: Abis.v1.ensRegistry,
            functionName: "setOwner",
            args: [namehash("eth"), Accounts.alice.address]
          })
        }]
      })

      const { dependent, refused } = yield* Effect.all({
        dependent: Write.simulate(Subname.remove({ name })),
        refused: Write.simulate(failing)
      }).pipe(Effect.provide(layer))

      assert.isTrue(dependent.ok)
      assert.isFalse(refused.ok)
    }))
})
