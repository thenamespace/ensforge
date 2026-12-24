import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Subname, Write } from "@ensforge/sdk/effect"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import type { DevnetWalletOptions } from "devnet/viem"
import { DevnetTest } from "devnet/vitest/effect"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import {
  createWalletClient,
  custom,
  encodeFunctionData,
  type Hex,
  hexToBigInt,
  hexToNumber,
  http,
  namehash
} from "viem"
import { optimism } from "viem/chains"

// An ensforge client on the devnet's L1 that signs as alice through an injected wallet with the given options; the
// calls the tests send: alice's reverse name, and a registry write the registry refuses, since alice does not own
// `eth`; and the two writes most tests send, alice's reverse name set twice.
const withWallet = Effect.fnUntraced(function*(options: DevnetWalletOptions) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const wallet = l1.wallet(Accounts.alice, options)
  const layer = Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    deployment: DevnetClient.deployment(l1),
    wallet: wallet.client,
    storage: Plan.memoryStorage()
  })
  const calls = {
    setName: (name: string) => ({
      to: l1.ensV1.reverseRegistrar.address,
      data: encodeFunctionData({ abi: Abis.v1.reverseRegistrar, functionName: "setName", args: [name] })
    }),
    takeEth: {
      to: l1.ensV1.registry.address,
      data: encodeFunctionData({
        abi: Abis.v1.ensRegistry,
        functionName: "setOwner",
        args: [namehash("eth"), Accounts.alice.address]
      })
    }
  }
  const setName = (name: string) => Write.fromCalls({ operation: "Test.setName", calls: [calls.setName(name)] })
  const nonce = () => l1.use((client) => client.getTransactionCount({ address: Accounts.alice.address }))

  return { l1, layer, wallet, calls, nonce, setName, writes: [setName("a.eth"), setName("b.eth")] as const }
})

const sent = (requests: ReadonlyArray<string>) =>
  requests.filter((method) => method === "eth_sendTransaction" || method === "wallet_sendCalls")

DevnetTest.layer(Mainnet, { isolate: true })("Write modes on the Mainnet devnet", (it) => {
  it.effect("sends consecutive steps as one bundle when the wallet sends atomic bundles", () =>
    Effect.gen(function*() {
      const { layer, wallet, writes } = yield* withWallet({ atomic: true })
      const events: Array<string> = []

      const result = yield* Write.send(writes, {
        onStep: (event) => events.push(`${event.step.id}:${event.status}:${event.bundleId === undefined}`)
      }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(sent(wallet.requests), ["wallet_sendCalls"])
      assert.isDefined(result.bundleId)
      assert.strictEqual(result.hashes.length, 2)
      assert.deepStrictEqual(events, [
        "0.calls:submitted:false",
        "1.calls:submitted:false",
        "0.calls:confirmed:true",
        "1.calls:confirmed:true"
      ])
    }))

  it.effect("lands none of a bundle's calls when one of them reverts", () =>
    Effect.gen(function*() {
      const { layer, wallet, calls, nonce, setName } = yield* withWallet({ atomic: true })
      const takeEth = Write.fromCalls({ operation: "Test.takeEth", calls: [calls.takeEth] })
      const before = yield* nonce()

      const error = yield* Effect.flip(
        Write.send([setName("a.eth"), takeEth], { simulate: false }).pipe(Effect.provide(layer))
      )

      assert.deepInclude(error.reason, { _tag: "ContractReverted" })
      assert.deepStrictEqual(sent(wallet.requests), ["wallet_sendCalls"])
      assert.strictEqual(yield* nonce(), before)
    }))

  it.effect("sends a single write as a bundle through the paymaster the wallet reports", () =>
    Effect.gen(function*() {
      const { layer, wallet, setName } = yield* withWallet({ atomic: true, paymaster: true })

      const result = yield* Write.send(setName("a.eth"), { paymaster: { url: "https://paymaster.example" } }).pipe(
        Effect.provide(layer)
      )

      assert.deepStrictEqual(sent(wallet.requests), ["wallet_sendCalls"])
      assert.isDefined(result.bundleId)
      assert.strictEqual(result.receipts.at(-1)?.status, "success")
    }))

  it.effect("sends a sponsored write as a bundle the wallet need not land atomically when it has no atomic bundles", () =>
    Effect.gen(function*() {
      const { layer, wallet, setName } = yield* withWallet({ atomic: false, paymaster: true })

      const result = yield* Write.send(setName("a.eth"), { paymaster: { url: "https://paymaster.example" } }).pipe(
        Effect.provide(layer)
      )

      assert.deepStrictEqual(sent(wallet.requests), ["wallet_sendCalls"])
      assert.isDefined(result.bundleId)
      assert.strictEqual(result.receipts.at(-1)?.status, "success")
    }))

  it.effect("sends a sponsored step's independent calls as one bundle to a wallet without atomic bundles", () =>
    Effect.gen(function*() {
      const { l1, layer, wallet, calls } = yield* withWallet({ atomic: false, paymaster: true })
      const write = Write.fromCalls({ calls: [calls.setName("a.eth"), calls.setName("b.eth")] })

      const result = yield* Write.send(write, { paymaster: { url: "https://paymaster.example" } }).pipe(
        Effect.provide(layer)
      )
      const landed = yield* l1.use((client) =>
        Promise.all(result.hashes.map((hash) => client.getTransactionReceipt({ hash })))
      )

      assert.deepStrictEqual(sent(wallet.requests), ["wallet_sendCalls"])
      assert.deepStrictEqual(landed.map((receipt) => receipt.status), ["success", "success"])
    }))

  it.effect("names the calls a partly landed bundle landed, and never sends them again on resume", () =>
    Effect.gen(function*() {
      const { l1, layer, wallet, calls, nonce } = yield* withWallet({ atomic: false, paymaster: true })
      const paymaster = { url: "https://paymaster.example" }
      const plan = yield* Write.prepare(
        Write.fromCalls({ calls: [calls.setName("a.eth"), calls.takeEth, calls.setName("b.eth")] })
      ).pipe(Effect.provide(layer))
      const before = yield* nonce()

      const error = yield* Effect.flip(Write.send(plan, { simulate: false, paymaster }).pipe(Effect.provide(layer)))
      const resumed = yield* Effect.flip(
        Write.resume({ id: plan.id }, { simulate: false, paymaster }).pipe(Effect.provide(layer))
      )
      const after = yield* nonce()

      const { reason } = error
      assert(reason._tag === "BundlePartiallyLanded")
      const { hashes } = reason
      const landed = yield* l1.use((client) => Promise.all(hashes.map((hash) => client.getTransaction({ hash }))))
      assert.deepStrictEqual(landed.map((transaction) => transaction.input), [calls.setName("a.eth").data])
      assert.deepInclude(resumed.reason, { _tag: "BundlePartiallyLanded", hashes })
      assert.deepStrictEqual(sent(wallet.requests), ["wallet_sendCalls"])
      assert.strictEqual(after, before + 1)
    }))

  it.effect("refuses a sponsored step that must land as one batch before asking a wallet without atomic bundles", () =>
    Effect.gen(function*() {
      const { l1, layer, wallet } = yield* withWallet({ atomic: false, paymaster: true })
      // Removing this subname wraps and deletes it, two calls that must land together.
      const { name } = yield* l1.fixtures.byId("v1.unwrapped.sub.wrapped-parent")

      const error = yield* Effect.flip(
        Write.send(Subname.remove({ name }), { paymaster: { url: "https://paymaster.example" } }).pipe(
          Effect.provide(layer)
        )
      )

      assert.deepInclude(error.reason, { _tag: "WalletBatchUnsupported" })
      assert.deepStrictEqual(sent(wallet.requests), [])
    }))

  it.effect("sends one transaction per call when the wallet has no atomic bundles", () =>
    Effect.gen(function*() {
      const { layer, wallet, writes } = yield* withWallet({ atomic: false })

      const result = yield* Write.send(writes).pipe(Effect.provide(layer))

      assert.deepStrictEqual(sent(wallet.requests), ["eth_sendTransaction", "eth_sendTransaction"])
      assert.isUndefined(result.bundleId)
      assert.strictEqual(result.receipts.at(-1)?.status, "success")
    }))

  it.effect("signs with a call's local account when the client has no wallet or account", () =>
    Effect.gen(function*() {
      const { l1, setName, nonce } = yield* withWallet({ atomic: false })
      const layer = Ensforge.layer({
        chain: l1.chain,
        transports: { [l1.chainId]: http(l1.rpcUrl) },
        deployment: DevnetClient.deployment(l1)
      })
      const before = yield* nonce()

      const result = yield* Write.send(setName("a.eth"), { account: Accounts.alice }).pipe(Effect.provide(layer))

      assert.strictEqual(result.receipts.at(-1)?.status, "success")
      assert.strictEqual(yield* nonce(), before + 1)
    }))

  it.effect("never bundles in sequential mode, and resolves without receipts at zero confirmations", () =>
    Effect.gen(function*() {
      const { layer, wallet, writes } = yield* withWallet({ atomic: true })

      const result = yield* Write.send(writes, { mode: "sequential", confirmations: 0 }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(sent(wallet.requests), ["eth_sendTransaction", "eth_sendTransaction"])
      assert.strictEqual(result.hashes.length, 2)
      assert.deepStrictEqual(result.receipts.map((receipt) => receipt.transactionHash), [result.hashes[0]])
    }))

  it.effect("refuses batch mode and a paymaster the wallet cannot honour before any prompt", () =>
    Effect.gen(function*() {
      const { layer, wallet, writes } = yield* withWallet({ atomic: false })

      const batch = yield* Effect.flip(Write.send(writes, { mode: "batch" }).pipe(Effect.provide(layer)))
      const paymaster = yield* Effect.flip(
        Write.send(writes, { paymaster: { url: "https://paymaster.example" } }).pipe(Effect.provide(layer))
      )

      assert.deepInclude(batch.reason, { _tag: "WalletBatchUnsupported" })
      assert.deepInclude(paymaster.reason, { _tag: "UnsupportedOnDeployment" })
      assert.deepStrictEqual(sent(wallet.requests), [])
    }))

  it.effect(
    "asks a wallet on another chain to switch, and fails with ChainMismatch when it refuses",
    () =>
      Effect.gen(function*() {
        const { layer, wallet, writes } = yield* withWallet({ atomic: false, chainId: 10 })

        const error = yield* Effect.flip(Write.send(writes).pipe(Effect.provide(layer)))

        assert.deepInclude(error.reason, { _tag: "ChainMismatch", actualChainId: 10 })
        assert.include(wallet.requests, "wallet_switchEthereumChain")
        assert.deepStrictEqual(sent(wallet.requests), [])
      }),
    { meta: { cases: ["A10"] } }
  )

  it.effect.each(
    [
      ["made for another chain, in one bundle", { chain: optimism, atomic: true }],
      ["made for another chain, one transaction at a time", { chain: optimism, atomic: false }],
      ["made without a chain, in one bundle", { chain: undefined, atomic: true }]
    ] as const
  )(
    "sends on the plan's chain through a wallet on it whose client was %s",
    ([, { atomic, chain }]) =>
      Effect.gen(function*() {
        const { l1, wallet, writes } = yield* withWallet({ atomic })
        const layer = Ensforge.layer({
          chain: l1.chain,
          transports: { [l1.chainId]: http(l1.rpcUrl) },
          deployment: DevnetClient.deployment(l1),
          wallet: createWalletClient({
            account: Accounts.alice.address,
            chain,
            transport: custom({ request: wallet.client.request })
          })
        })

        const result = yield* Write.send(writes).pipe(Effect.provide(layer))

        assert.strictEqual(result.receipts.at(-1)?.status, "success")
      })
  )

  // viem follows a replaced transaction to its replacement's receipt, which a cancellation gives a success status.
  it.effect("fails a step whose transaction the wallet cancelled, though the cancellation landed", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      // The pending transaction as the write's receipt wait first reads it: only then can it see a replacement.
      const seen = yield* Deferred.make<{ readonly nonce: Hex; readonly maxFeePerGas: Hex }>()
      const layer = Ensforge.layer({
        chain: l1.chain,
        transports: {
          [l1.chainId]: http(l1.rpcUrl, {
            onFetchResponse: async (response) => {
              const { result } = await response.clone().json() as {
                readonly result?: {
                  readonly blockNumber?: Hex | null
                  readonly nonce?: Hex
                  readonly maxFeePerGas?: Hex
                }
              }
              if (result?.blockNumber === null && result.nonce !== undefined && result.maxFeePerGas !== undefined) {
                Deferred.doneUnsafe(seen, Exit.succeed({ nonce: result.nonce, maxFeePerGas: result.maxFeePerGas }))
              }
            }
          })
        },
        deployment: DevnetClient.deployment(l1),
        account: Accounts.alice,
        storage: Plan.memoryStorage(),
        publicRpc: false
      })
      const setName = Write.fromCalls({
        operation: "Test.setName",
        calls: [{
          to: l1.ensV1.reverseRegistrar.address,
          data: encodeFunctionData({ abi: Abis.v1.reverseRegistrar, functionName: "setName", args: ["a.eth"] })
        }]
      })

      const error = yield* Effect.gen(function*() {
        yield* l1.use((client) => client.setAutomine(false))
        const fiber = yield* Effect.forkChild(Effect.flip(Write.send(setName).pipe(Effect.provide(layer))))
        const pending = yield* Deferred.await(seen)
        yield* l1.use((client) =>
          client.sendTransaction({
            account: Accounts.alice,
            to: Accounts.alice.address,
            value: 0n,
            nonce: hexToNumber(pending.nonce),
            maxFeePerGas: hexToBigInt(pending.maxFeePerGas) * 2n,
            maxPriorityFeePerGas: hexToBigInt(pending.maxFeePerGas)
          })
        )
        yield* l1.mine()

        return yield* Fiber.join(fiber)
      }).pipe(Effect.ensuring(Effect.ignore(l1.use((client) => client.setAutomine(true)))))

      assert.deepInclude(error.reason, { _tag: "TransactionReplaced", replacedBy: "cancelled" })
    }))

  it.effect("stops polling for the receipt when the send is interrupted", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      let requests = 0
      const layer = Ensforge.layer({
        chain: l1.chain,
        transports: { [l1.chainId]: http(l1.rpcUrl, { onFetchRequest: () => void requests++ }) },
        deployment: DevnetClient.deployment(l1),
        account: Accounts.alice,
        storage: Plan.memoryStorage(),
        publicRpc: false,
        pollingInterval: 20
      })
      // Another client that waits as the send does, and gives up: it outlasts several of the send's polls.
      const outlast = (hash: Hex) =>
        Effect.flip(
          l1.use((client) => client.waitForTransactionReceipt({ hash, pollingInterval: 20, timeout: 200 }))
        )
      const submitted = yield* Deferred.make<Hex>()

      const polls = yield* Effect.gen(function*() {
        yield* l1.use((client) => client.setAutomine(false))
        const fiber = yield* Effect.forkChild(
          Write.send(Write.fromCalls({ calls: [{ to: Accounts.bob.address, data: "0x", value: 1n }] }), {
            onStep: ({ status, hashes }) => {
              if (status === "submitted") Deferred.doneUnsafe(submitted, Exit.succeed(hashes![0]!))
            }
          }).pipe(Effect.provide(layer))
        )
        const hash = yield* Deferred.await(submitted)
        const start = requests
        yield* outlast(hash)
        const waiting = requests - start
        yield* Fiber.interrupt(fiber)
        const interrupted = requests
        yield* outlast(hash)

        return { waiting, interrupted: requests - interrupted }
      }).pipe(Effect.ensuring(Effect.ignore(l1.use((client) => client.setAutomine(true)))))

      assert.isAbove(polls.waiting, 0)
      assert.strictEqual(polls.interrupted, 0)
    }))
})
