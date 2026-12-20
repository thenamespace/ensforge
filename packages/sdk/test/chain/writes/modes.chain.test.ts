import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Write } from "@ensforge/sdk/effect"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { createWalletClient, encodeFunctionData, http } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { Mainnet } from "../../devnet/index.ts"
import { devnetWallet } from "../wallet.test-utils.ts"

// An ensforge client on the devnet's L1 that signs as alice through an injected wallet with the given capabilities,
// and the two writes every test sends: alice's reverse name, set twice.
const withWallet = Effect.fnUntraced(function*(capabilities: Parameters<typeof devnetWallet>[2]) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const wallet = devnetWallet(l1, accounts.alice, capabilities)
  const layer = Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    deployment: toDeployment(l1),
    wallet: createWalletClient({ account: accounts.alice.address, chain: l1.chain, transport: wallet.transport }),
    storage: Plan.memoryStorage()
  })
  const setName = (name: string) =>
    Write.fromCalls({
      operation: "Test.setName",
      calls: [{
        to: l1.ensV1.reverseRegistrar.address,
        data: encodeFunctionData({ abi: Abis.v1.reverseRegistrar, functionName: "setName", args: [name] })
      }]
    })

  return { l1, layer, requests: wallet.requests, writes: [setName("a.eth"), setName("b.eth")] as const }
})

const sent = (requests: ReadonlyArray<string>) =>
  requests.filter((method) => method === "eth_sendTransaction" || method === "wallet_sendCalls")

DevnetTest.layer(Mainnet)("Write modes on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect("sends consecutive steps as one bundle when the wallet sends atomic bundles", () =>
      Effect.gen(function*() {
        const { layer, requests, writes } = yield* withWallet({ atomic: true })
        const events: Array<string> = []

        const result = yield* Write.send(writes, {
          onStep: (event) => events.push(`${event.step.id}:${event.status}:${event.bundleId === undefined}`)
        }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(sent(requests), ["wallet_sendCalls"])
        assert.isDefined(result.bundleId)
        assert.strictEqual(result.hashes.length, 2)
        assert.deepStrictEqual(events, [
          "0.calls:submitted:false",
          "1.calls:submitted:false",
          "0.calls:confirmed:true",
          "1.calls:confirmed:true"
        ])
      }))

    it.effect("sends one transaction per call when the wallet has no atomic bundles", () =>
      Effect.gen(function*() {
        const { layer, requests, writes } = yield* withWallet({ atomic: false })

        const result = yield* Write.send(writes).pipe(Effect.provide(layer))

        assert.deepStrictEqual(sent(requests), ["eth_sendTransaction", "eth_sendTransaction"])
        assert.isUndefined(result.bundleId)
        assert.strictEqual(result.receipts.at(-1)?.status, "success")
      }))

    it.effect("never bundles in sequential mode, and resolves without receipts at zero confirmations", () =>
      Effect.gen(function*() {
        const { layer, requests, writes } = yield* withWallet({ atomic: true })

        const result = yield* Write.send(writes, { mode: "sequential", confirmations: 0 }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(sent(requests), ["eth_sendTransaction", "eth_sendTransaction"])
        assert.strictEqual(result.hashes.length, 2)
        assert.deepStrictEqual(result.receipts.map((receipt) => receipt.transactionHash), [result.hashes[0]])
      }))

    it.effect("refuses batch mode and a paymaster the wallet cannot honour before any prompt", () =>
      Effect.gen(function*() {
        const { layer, requests, writes } = yield* withWallet({ atomic: false })

        const batch = yield* Effect.flip(Write.send(writes, { mode: "batch" }).pipe(Effect.provide(layer)))
        const paymaster = yield* Effect.flip(
          Write.send(writes, { paymaster: { url: "https://paymaster.example" } }).pipe(Effect.provide(layer))
        )

        assert.deepInclude(batch.reason, { _tag: "WalletBatchUnsupported" })
        assert.deepInclude(paymaster.reason, { _tag: "UnsupportedOnDeployment" })
        assert.deepStrictEqual(sent(requests), [])
      }))

    it.effect(
      "asks a wallet on another chain to switch, and fails with ChainMismatch when it refuses",
      () =>
        Effect.gen(function*() {
          const { layer, requests, writes } = yield* withWallet({ atomic: false, chainId: 10 })

          const error = yield* Effect.flip(Write.send(writes).pipe(Effect.provide(layer)))

          assert.deepInclude(error.reason, { _tag: "ChainMismatch", actualChainId: 10 })
          assert.include(requests, "wallet_switchEthereumChain")
          assert.deepStrictEqual(sent(requests), [])
        }),
      { meta: { cases: ["A10"] } }
    )
  })
})
