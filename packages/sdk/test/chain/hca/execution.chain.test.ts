import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Hca, HcaExecutor, Registration, Write } from "@ensforge/sdk/effect"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Queue from "effect/Queue"
import {
  type Address,
  encodeFunctionData,
  type Hex,
  hexToBigInt,
  hexToNumber,
  http,
  isAddressEqual,
  namehash
} from "viem"

import { signerOn } from "../writes/writes.test-utils.ts"

interface Pending {
  readonly to: Address
  readonly input: Hex
  readonly value: Hex
  readonly nonce: Hex
  readonly gas: Hex
  readonly maxFeePerGas: Hex
}

DevnetTest.layer(Mainnet, { isolate: true })("HCA executions on the Mainnet devnet", (it) => {
  it.effect("follows an execution the owner sped up in the wallet to its replacement", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const signer = yield* DevnetTest.TestAccount
      // The execution as the route's receipt wait first reads it: only then can it see a replacement.
      const seen = yield* Queue.unbounded<Pending>()
      const layer = Ensforge.layer({
        chain: l1.chain,
        transports: {
          [l1.chainId]: http(l1.rpcUrl, {
            onFetchResponse: async (response) => {
              const { result } = await response.clone().json() as {
                readonly result?: Partial<Pending> & { readonly blockNumber?: Hex | null }
              }
              const { blockNumber, to, input, value, nonce, gas, maxFeePerGas } = result ?? {}
              if (
                blockNumber === null && to !== undefined && input !== undefined && value !== undefined
                && nonce !== undefined && gas !== undefined && maxFeePerGas !== undefined
              ) {
                Queue.offerUnsafe(seen, { to, input, value, nonce, gas, maxFeePerGas })
              }
            }
          })
        },
        deployment: DevnetClient.deployment(l1),
        account: signer,
        storage: Plan.memoryStorage(),
        publicRpc: false,
        pollingInterval: 100
      })
      const to = "0x00000000000000000000000000000000000a11ce"
      const { value: hca } = yield* Write.send(Hca.deploy()).pipe(Effect.provide(layer))

      const { replacement, sent } = yield* Effect.gen(function*() {
        yield* l1.use((client) => client.setAutomine(false))
        const fiber = yield* Effect.forkChild(
          Write.send(Hca.execute({ calls: [{ to, data: "0x", value: 1n }] }), { via: Hca.route() }).pipe(
            Effect.provide(layer)
          )
        )
        // A slow node also shows the deployment while it is pending: only the execution goes to the HCA.
        const pending = yield* Queue.take(seen).pipe(
          Effect.repeat({ until: ({ to }) => isAddressEqual(to, hca.address) })
        )
        const replacement = yield* l1.use((client) =>
          client.sendTransaction({
            account: signer,
            to: pending.to,
            data: pending.input,
            value: hexToBigInt(pending.value),
            nonce: hexToNumber(pending.nonce),
            gas: hexToBigInt(pending.gas),
            maxFeePerGas: hexToBigInt(pending.maxFeePerGas) * 2n,
            maxPriorityFeePerGas: hexToBigInt(pending.maxFeePerGas)
          })
        )
        yield* l1.mine()

        return { replacement, sent: yield* Fiber.join(fiber) }
      }).pipe(Effect.ensuring(Effect.ignore(l1.use((client) => client.setAutomine(true)))))
      const received = yield* l1.use((client) => client.getBalance({ address: to }))

      assert.deepStrictEqual(sent.hashes, [replacement])
      assert.strictEqual(received, 1n)
    }))

  it.effect("fails ReceiptTimeout when a routed step stays pending past the send's timeout", () =>
    Effect.gen(function*() {
      const { layer } = yield* signerOn(Accounts.alice)
      const via = Write.via({
        id: "relayer",
        send: () => Effect.succeed("job-1"),
        status: () => Effect.succeed({ status: "pending" as const })
      })

      const error = yield* Effect.flip(
        Write.send(Write.fromCalls({ calls: [{ to: Accounts.user.address, data: "0x" }] }), { via, timeout: 50 })
      ).pipe(Effect.provide(layer))

      assert.strictEqual(error.reason._tag, "ReceiptTimeout")
    }))

  it.effect("spends the HCA's own ETH first, whoever sends, and the owner's for what it lacks", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(yield* DevnetTest.TestAccount)
      const to = "0x00000000000000000000000000000000000b0b00"
      const balanceOf = (address: Address) => l1.use((client) => client.getBalance({ address }))
      const pay = (value: bigint) => Hca.execute({ calls: [{ to, data: "0x", value }] })

      const result = yield* Effect.gen(function*() {
        const { value } = yield* Write.send(Hca.deploy())
        yield* l1.use((client) => client.setBalance({ address: value.address, value: 10n }))
        yield* Write.send(pay(4n))
        const direct = yield* balanceOf(value.address)
        yield* Write.send(pay(1n), { via: Hca.route() })
        const routed = yield* balanceOf(value.address)
        // The HCA has 5: the first payment leaves 2 for the second, and the owner adds 1.
        const merged = yield* Write.send([pay(3n), pay(3n)])

        return { direct, routed, merged, left: yield* balanceOf(value.address) }
      }).pipe(Effect.provide(layer))

      assert.deepStrictEqual([result.direct, result.routed, result.left], [6n, 5n, 0n])
      assert.deepStrictEqual(result.merged.plan.calls.map(({ value }) => value), [0n, 1n])
      assert.strictEqual(yield* balanceOf(to), 11n)
    }))

  it.effect("simulates the calls of an HCA its executor has yet to deploy", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(yield* DevnetTest.TestAccount)
      const via = Hca.route({
        executors: [HcaExecutor.bundler({ url: l1.aa.bundler.url, paymaster: l1.aa.paymaster.url })]
      })
      const takeEth = Hca.execute({
        calls: [{
          to: l1.ensV1.registry.address,
          data: encodeFunctionData({
            abi: Abis.v1.ensRegistry,
            functionName: "setOwner",
            args: [namehash("eth"), Accounts.alice.address]
          }),
          value: 0n
        }]
      })
      const ping = Hca.execute({ calls: [{ to: Accounts.user.address, data: "0x", value: 0n }] })

      const { refused, sent, deployed } = yield* Effect.gen(function*() {
        const refused = yield* Write.simulate(takeEth, { via })
        const sent = yield* Write.send(ping, { via })

        return { refused, sent, deployed: (yield* Hca.get()).deployed }
      }).pipe(Effect.provide(layer))

      assert.isFalse(refused.ok)
      assert.lengthOf(sent.hashes, 1)
      assert.isTrue(deployed)
    }))

  it.effect("signs executions, UserOperations and permits as the call's account, not the client's", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const account = yield* DevnetTest.TestAccount
      const { usdc } = l1.ensV2.paymentTokens
      yield* l1.fund({ address: account.address, tokens: { [usdc]: 10n ** 30n } })
      const options = {
        chain: l1.chain,
        transports: { [l1.chainId]: http(l1.rpcUrl) },
        deployment: DevnetClient.deployment(l1),
        publicRpc: false as const
      }
      const walletless = Ensforge.layer({ ...options, storage: Plan.memoryStorage() })
      const asAlice = Ensforge.layer({ ...options, account: Accounts.alice, storage: Plan.memoryStorage() })
      const bundled = Hca.route({
        executors: [HcaExecutor.bundler({ url: l1.aa.bundler.url, paymaster: l1.aa.paymaster.url })]
      })
      const ping = Hca.execute({ calls: [{ to: Accounts.user.address, data: "0x", value: 0n }] })
      const register = Registration.register({
        names: "hca-call-account.eth",
        duration: Registration.years(1),
        paymentToken: usdc
      })

      const owned = yield* Write.send(ping, { account, via: Hca.route() }).pipe(Effect.provide(walletless))
      const fromWalletless = yield* Write.send(ping, { account, via: bundled }).pipe(Effect.provide(walletless))
      const fromAlice = yield* Write.send(ping, { account, via: bundled }).pipe(Effect.provide(asAlice))
      // The token refuses a permit another account signed, so the commit's simulation proves the signer.
      const funded = yield* Write.simulate(register, { account, via: bundled }).pipe(Effect.provide(asAlice))

      assert.deepStrictEqual(owned.plan.steps.map(({ id }) => id), ["hca-setup", "execute"])
      assert.lengthOf(fromWalletless.hashes, 1)
      assert.lengthOf(fromAlice.hashes, 1)
      assert.include(funded.plan.warnings.map(({ code }) => code), "HCA_FUNDING")
      assert.isTrue(funded.steps[0]?.ok)
    }))
})
