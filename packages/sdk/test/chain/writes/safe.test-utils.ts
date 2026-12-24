import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge } from "@ensforge/sdk/effect"
import { DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import * as Effect from "effect/Effect"
import {
  type Address,
  concat,
  createWalletClient,
  custom,
  encodeFunctionData,
  encodePacked,
  type Hex,
  http,
  numberToHex,
  parseEventLogs,
  size,
  zeroAddress
} from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import { interceptedRpc } from "./writes.test-utils.ts"

// The canonical Safe v1.4.1 deployment the devnet's `aa` module installs.
const singleton: Address = "0x41675C099F32341bf84BFc5382aF534df5C7461a"
const proxyFactory: Address = "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67"
const multiSendCallOnly: Address = "0x9641d764fc13c8B624c04430C7356C1C7C8102e2"

/**
 * A transaction the Safe wallet proposed: what it runs, and the `safeTxHash` its owners sign.
 *
 * @internal
 */
export interface Proposal {
  readonly safeTxHash: Hex
  readonly to: Address
  readonly value: bigint
  readonly data: Hex
  /** `0` calls `to`, `1` delegates to it, as a bundle does to `MultiSendCallOnly`. */
  readonly operation: 0 | 1
  readonly safeTxGas: bigint
}

interface Call {
  readonly to: Address
  readonly data?: Hex | undefined
  readonly value?: Hex | undefined
}

/**
 * A Safe of `owners` with `threshold` on the Mainnet devnet's L1, and an ensforge client whose wallet acts as
 * Safe{Wallet} does over WalletConnect: `eth_sendTransaction` proposes a Safe transaction and answers with its
 * `safeTxHash`, and the transaction lands only once `execute` collects the owners' signatures. With `executeWith`,
 * those owners sign and execute each proposal before the wallet answers, as a 1-of-1 Safe's owner does.
 * `safeTxGas` makes executions that fail log `ExecutionFailure` instead of reverting. With `bundles`, the wallet
 * reports atomic EIP-5792 bundles and proposes each as one Safe transaction through `MultiSendCallOnly`, answering
 * with its `safeTxHash` as the bundle id, and knows no bundle's status: once proposed, a bundle is the owners'.
 *
 * @internal
 */
export const safeOn = Effect.fnUntraced(function*(options: {
  readonly owners: ReadonlyArray<PrivateKeyAccount>
  readonly threshold: number
  readonly executeWith?: ReadonlyArray<PrivateKeyAccount> | undefined
  readonly safeTxGas?: bigint | undefined
  readonly bundles?: boolean | undefined
  /** Sees each RPC request of the client first, and fails it by throwing. */
  readonly beforeRpc?: ((method: string) => unknown) | undefined
}) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const [deployer] = options.owners
  if (deployer === undefined) return yield* Effect.die("a Safe needs an owner")

  const setup = encodeFunctionData({
    abi: Abis.safe.safe,
    functionName: "setup",
    args: [
      options.owners.map((owner) => owner.address),
      BigInt(options.threshold),
      zeroAddress,
      "0x",
      zeroAddress,
      zeroAddress,
      BigInt(0),
      zeroAddress
    ]
  })
  const created = yield* l1.send({
    account: deployer,
    to: proxyFactory,
    data: encodeFunctionData({
      abi: Abis.safe.safeProxyFactory,
      functionName: "createProxyWithNonce",
      args: [singleton, setup, BigInt(Date.now())]
    })
  })
  const [creation] = parseEventLogs({
    abi: Abis.safe.safeProxyFactory,
    eventName: "ProxyCreation",
    logs: created.receipt.logs
  })
  if (creation === undefined) return yield* Effect.die("the proxy factory created no Safe")
  const safe = creation.args.proxy

  const proposals: Array<Proposal> = []
  const requests: Array<string> = []
  const node = http(l1.rpcUrl)({ chain: l1.chain })
  const safeTxGas = options.safeTxGas ?? BigInt(0)

  const execTransaction = (proposal: Proposal, owners: ReadonlyArray<PrivateKeyAccount>) =>
    Promise.all(
      // A Safe checks its owners' signatures in ascending address order.
      [...owners].sort((a, b) => (BigInt(a.address) < BigInt(b.address) ? -1 : 1)).map((owner) =>
        owner.sign({ hash: proposal.safeTxHash })
      )
    ).then((signatures) =>
      encodeFunctionData({
        abi: Abis.safe.safe,
        functionName: "execTransaction",
        args: [
          proposal.to,
          proposal.value,
          proposal.data,
          proposal.operation,
          proposal.safeTxGas,
          BigInt(0),
          BigInt(0),
          zeroAddress,
          zeroAddress,
          concat(signatures)
        ]
      })
    )

  const propose = async (transaction: Omit<Proposal, "safeTxHash" | "safeTxGas">) => {
    const proposal = { ...transaction, safeTxGas }
    const safeTxHash = await l1.client.readContract({
      address: safe,
      abi: Abis.safe.safe,
      functionName: "getTransactionHash",
      args: [
        proposal.to,
        proposal.value,
        proposal.data,
        proposal.operation,
        safeTxGas,
        BigInt(0),
        BigInt(0),
        zeroAddress,
        zeroAddress,
        // Proposals take the Safe's nonces in order, from its first.
        BigInt(proposals.length)
      ]
    })
    proposals.push({ ...proposal, safeTxHash })
    if (options.executeWith !== undefined) {
      const owner = options.executeWith[0]!
      const hash = await l1.client.sendTransaction({
        account: owner,
        to: safe,
        data: await execTransaction({ ...proposal, safeTxHash }, options.executeWith)
      })
      await l1.client.waitForTransactionReceipt({ hash })
    }

    return safeTxHash
  }

  const provider = {
    request: ({ method, params }: { readonly method: string; readonly params?: ReadonlyArray<unknown> }) => {
      requests.push(method)
      if (method === "eth_accounts" || method === "eth_requestAccounts") return Promise.resolve([safe])
      if (method === "eth_chainId") return Promise.resolve(numberToHex(l1.chainId))
      if (method === "eth_sendTransaction") {
        const [call] = params as readonly [Call]

        return propose({ to: call.to, value: BigInt(call.value ?? 0), data: call.data ?? "0x", operation: 0 })
      }
      if (options.bundles === true && method === "wallet_getCapabilities") {
        return Promise.resolve({ [numberToHex(l1.chainId)]: { atomic: { status: "supported" } } })
      }
      if (options.bundles === true && method === "wallet_sendCalls") {
        const [{ calls }] = params as readonly [{ readonly calls: ReadonlyArray<Call> }]
        const transactions = concat(calls.map((call) => {
          const data = call.data ?? "0x"

          return encodePacked(["uint8", "address", "uint256", "uint256", "bytes"], [
            0,
            call.to,
            BigInt(call.value ?? 0),
            BigInt(size(data)),
            data
          ])
        }))
        const data = encodeFunctionData({
          abi: Abis.safe.multiSendCallOnly,
          functionName: "multiSend",
          args: [transactions]
        })

        return propose({ to: multiSendCallOnly, value: BigInt(0), data, operation: 1 }).then((id) => ({ id }))
      }
      if (method.startsWith("wallet_")) {
        return Promise.reject(Object.assign(new Error(`${method} is not supported`), { code: 4200 }))
      }

      return node.request({ method, params } as never)
    }
  }
  const wallet = createWalletClient({ account: safe, chain: l1.chain, transport: custom(provider) })
  const layer = Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: interceptedRpc(l1.rpcUrl, options.beforeRpc ?? (() => undefined)) },
    deployment: DevnetClient.deployment(l1),
    wallet,
    storage: Plan.memoryStorage(),
    publicRpc: false,
    pollingInterval: 50
  })

  return {
    l1,
    safe,
    layer,
    proposals,
    requests,
    /** The owners sign the proposal of `safeTxHash`, and the first of them executes it. */
    execute: Effect.fnUntraced(function*(safeTxHash: Hex, owners: ReadonlyArray<PrivateKeyAccount>) {
      const proposal = proposals.find((candidate) => candidate.safeTxHash === safeTxHash)
      if (proposal === undefined) return yield* Effect.die(`no proposal ${safeTxHash}`)

      const data = yield* l1.use(() => execTransaction(proposal, owners))

      return yield* l1.send({ account: owners[0]!, to: safe, data })
    })
  }
})
