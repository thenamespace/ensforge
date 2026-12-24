import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge } from "@ensforge/sdk/effect"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import {
  type Address,
  createWalletClient,
  custom,
  type EIP1193Parameters,
  encodeFunctionData,
  type Hex,
  hexToBigInt,
  hexToNumber,
  http
} from "viem"

import { interceptedRpc } from "./writes.test-utils.ts"

interface Pending {
  readonly to: Address
  readonly input: Hex
  readonly nonce: Hex
  readonly gas: Hex
  readonly maxFeePerGas: Hex
}

/**
 * A client that signs as alice with a local account, and a wallet that speeds up her next pending transaction. `before`
 * sees every RPC request first, and fails it by throwing.
 *
 * @internal
 */
export const speedingUp = Effect.fnUntraced(function*(before: (method: string) => unknown = () => undefined) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  // Each pending transaction as the write's receipt wait first reads it: only then can it see a replacement.
  const seen = yield* Queue.unbounded<Pending>()
  const node = http(l1.rpcUrl)({})
  const layer = Ensforge.layer({
    chain: l1.chain,
    transports: {
      [l1.chainId]: custom({
        request: async (request: EIP1193Parameters) => {
          before(request.method)
          const answer = await node.request(request as never)
          if (request.method === "eth_getTransactionByHash") {
            const pending = answer as Pending & { readonly blockNumber: Hex | null } | null
            if (pending?.blockNumber === null) Queue.offerUnsafe(seen, pending)
          }

          return answer
        }
      }, { retryCount: 0 })
    },
    deployment: DevnetClient.deployment(l1),
    account: Accounts.alice,
    storage: Plan.memoryStorage(),
    publicRpc: false,
    // A replacement shows on the next block poll: the default 4 seconds would take two of the test's 10.
    pollingInterval: 100
  })
  // It keeps the transaction's gas limit: an estimate against the pending state would be too low.
  const speedUp = Effect.gen(function*() {
    const pending = yield* Queue.take(seen)
    const hash = yield* l1.use((client) =>
      client.sendTransaction({
        account: Accounts.alice,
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

  return { ...(yield* calls), layer, speedUp }
})

// Alice's nonce, and the calls the tests send: her reverse name.
const calls = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Mainnet, "l1")

  return {
    l1,
    setName: (name: string) => ({
      to: l1.ensV1.reverseRegistrar.address,
      data: encodeFunctionData({ abi: Abis.v1.reverseRegistrar, functionName: "setName", args: [name] })
    }),
    nonce: () => l1.use((client) => client.getTransactionCount({ address: Accounts.alice.address }))
  }
})

/**
 * A client that signs as alice through an injected wallet. `beforeRpc` and `beforeWallet` see each request first, and
 * fail it by throwing.
 *
 * @internal
 */
export const throughWallet = Effect.fnUntraced(function*(options: {
  readonly atomic?: boolean
  readonly storage?: Plan.Storage
  readonly beforeRpc?: (method: string) => unknown
  readonly beforeWallet?: (method: string) => unknown
} = {}) {
  const { l1, ...rest } = yield* calls
  const wallet = l1.wallet(Accounts.alice, { atomic: options.atomic ?? false })
  const storage = options.storage ?? Plan.memoryStorage()
  const layer = Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: interceptedRpc(l1.rpcUrl, options.beforeRpc ?? (() => undefined)) },
    deployment: DevnetClient.deployment(l1),
    wallet: createWalletClient({
      account: Accounts.alice.address,
      chain: l1.chain,
      transport: custom({
        request: async (request: EIP1193Parameters) => {
          await options.beforeWallet?.(request.method)

          return wallet.client.request(request as never)
        }
      }, { retryCount: 0 })
    }),
    storage,
    publicRpc: false,
    pollingInterval: 50
  })

  return { ...rest, l1, layer, storage, wallet }
})
