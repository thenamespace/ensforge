import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Write } from "@ensforge/sdk/effect"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Queue from "effect/Queue"
import { type Address, encodeFunctionData, type Hex, hexToBigInt, hexToNumber, http, namehash } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { Mainnet } from "../../devnet/index.ts"

interface Pending {
  readonly to: Address
  readonly input: Hex
  readonly nonce: Hex
  readonly gas: Hex
  readonly maxFeePerGas: Hex
}

DevnetTest.layer(Mainnet, { isolate: true })("Write.resume on the Mainnet devnet", (it) => {
  it.effect("confirms a step the wallet sped up instead of sending it again", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      // Each pending transaction as the write's receipt wait first reads it: only then can it see a replacement.
      const seen = yield* Queue.unbounded<Pending>()
      const layer = Ensforge.layer({
        chain: l1.chain,
        transports: {
          [l1.chainId]: http(l1.rpcUrl, {
            onFetchResponse: async (response) => {
              const { result } = await response.clone().json() as {
                readonly result?: Partial<Pending> & { readonly blockNumber?: Hex | null }
              }
              const { blockNumber, to, input, nonce, gas, maxFeePerGas } = result ?? {}
              if (
                blockNumber === null && to !== undefined && input !== undefined && nonce !== undefined
                && gas !== undefined && maxFeePerGas !== undefined
              ) {
                Queue.offerUnsafe(seen, { to, input, nonce, gas, maxFeePerGas })
              }
            }
          })
        },
        deployment: toDeployment(l1),
        account: accounts.alice,
        storage: Plan.memoryStorage(),
        publicRpc: false,
        // A replacement shows on the next block poll: the default 4 seconds would take two of the test's 10.
        pollingInterval: 100
      })
      const setName = (name: string) => ({
        to: l1.ensV1.reverseRegistrar.address,
        data: encodeFunctionData({ abi: Abis.v1.reverseRegistrar, functionName: "setName", args: [name] })
      })
      // The second step reverts, since alice does not own `eth`: the send stops after the first step, and so does the
      // resume.
      const takeEth = {
        to: l1.ensV1.registry.address,
        data: encodeFunctionData({
          abi: Abis.v1.ensRegistry,
          functionName: "setOwner",
          args: [namehash("eth"), accounts.alice.address]
        })
      }
      const writes = [
        Write.fromCalls({ operation: "Test.setName", calls: [setName("a.eth"), setName("b.eth")] }),
        Write.fromCalls({ operation: "Test.takeEth", calls: [takeEth] })
      ] as const
      // The wallet speeds up the next pending transaction, keeping its gas limit: an estimate against the pending
      // state would be too low.
      const speedUp = Effect.gen(function*() {
        const pending = yield* Queue.take(seen)
        const hash = yield* l1.use((client) =>
          client.sendTransaction({
            account: accounts.alice,
            to: pending.to,
            data: pending.input,
            nonce: hexToNumber(pending.nonce),
            gas: hexToBigInt(pending.gas),
            maxFeePerGas: hexToBigInt(pending.maxFeePerGas) * 2n,
            maxPriorityFeePerGas: hexToBigInt(pending.maxFeePerGas)
          })
        )
        yield* l1.mine()

        return hash
      })
      const nonce = () => l1.use((client) => client.getTransactionCount({ address: accounts.alice.address }))
      const before = yield* nonce()

      // The step's first call is sped up while it waits for the second, and the second while the plan waits for it.
      const { failed, speedUps } = yield* Effect.gen(function*() {
        yield* l1.use((client) => client.setAutomine(false))
        const fiber = yield* Effect.forkChild(
          Effect.flip(Write.send(writes, { simulate: false }).pipe(Effect.provide(layer)))
        )
        const speedUps = [yield* speedUp, yield* speedUp]

        return { failed: yield* Fiber.join(fiber), speedUps }
      }).pipe(Effect.ensuring(Effect.ignore(l1.use((client) => client.setAutomine(true)))))
      const id = failed.planId ?? ""
      const events: Array<string> = []
      yield* Effect.flip(
        Write.resume({ id }, { onStep: (event) => events.push(`${event.step.id}:${event.status}`) }).pipe(
          Effect.provide(layer)
        )
      )
      const progress = yield* Write.getProgress({ id }).pipe(Effect.provide(layer))
      const after = yield* nonce()

      assert.deepStrictEqual(progress.submitted["0.calls"], speedUps)
      assert.deepStrictEqual(events, ["0.calls:confirmed", "1.calls:failed"])
      assert.strictEqual(after, before + 2)
    }), { meta: { cases: ["A11"] } })

  it.effect(
    "sends the calls of a step that were not sent before it stopped, and only those",
    () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const storage = Plan.memoryStorage()
        // Without atomic bundles the step's two calls go one transaction at a time: the first wallet approves one.
        const layerOf = (rejectAfter: number | undefined) =>
          Ensforge.layer({
            chain: l1.chain,
            transports: { [l1.chainId]: http(l1.rpcUrl) },
            deployment: toDeployment(l1),
            wallet: l1.wallet(accounts.alice, { atomic: false, rejectAfter }).client,
            storage,
            publicRpc: false
          })
        const setName = (name: string) => ({
          to: l1.ensV1.reverseRegistrar.address,
          data: encodeFunctionData({ abi: Abis.v1.reverseRegistrar, functionName: "setName", args: [name] })
        })
        const write = Write.fromCalls({
          operation: "Test.setName",
          calls: [setName("first.eth"), setName("second.eth")]
        })
        const nonce = () => l1.use((client) => client.getTransactionCount({ address: accounts.alice.address }))
        const before = yield* nonce()

        const stopped = yield* Effect.flip(Write.send(write, { simulate: false }).pipe(Effect.provide(layerOf(1))))
        const events: Array<string> = []
        const resumed = yield* Write.resume({ id: stopped.planId ?? "" }, {
          onStep: (event) => events.push(`${event.step.id}:${event.status}`)
        }).pipe(Effect.provide(layerOf(undefined)))
        const name = yield* l1.use((client) =>
          client.readContract({
            address: l1.ensV1.publicResolver.address,
            abi: Abis.v1.publicResolver,
            functionName: "name",
            args: [namehash(`${accounts.alice.address.slice(2).toLowerCase()}.addr.reverse`)]
          })
        )

        assert.strictEqual(yield* nonce(), before + 2)
        assert.strictEqual(resumed.hashes.length, 2)
        assert.strictEqual(name, "second.eth")
        assert.deepStrictEqual(events, ["calls:submitted", "calls:confirmed"])
      }),
    { meta: { cases: ["A16"] } }
  )
})
