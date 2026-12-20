import {
  type Address,
  type Chain,
  createWalletClient,
  custom,
  type Hex,
  hexToBigInt,
  http,
  keccak256,
  type PrivateKeyAccount,
  publicActions,
  toHex,
  type TypedDataDefinition
} from "viem"

interface Options {
  /** Whether `wallet_getCapabilities` reports atomic bundles as supported. */
  readonly atomic: boolean
  /** Whether it reports an ERC-7677 paymaster service. */
  readonly paymaster?: boolean | undefined
  /** The chain the wallet says it is on; the devnet chain's by default. It refuses to switch away from it. */
  readonly chainId?: number | undefined
}

/**
 * An EIP-1193 wallet for `account` on a devnet chain, as an app's injected wallet would be, for the EIP-5792 paths
 * anvil does not serve (`wallet_getCapabilities`, `wallet_sendCalls`, `wallet_getCallsStatus`). It really executes:
 * transactions are signed by `account` and sent to the node, and a bundle runs its calls in order inside an
 * `evm_snapshot`, reverted when one fails, so it is atomic. It records the methods it was asked.
 *
 * @internal
 */
export const devnetWallet = (
  chain: { readonly chain: Chain; readonly chainId: number; readonly rpcUrl: string },
  account: PrivateKeyAccount,
  options: Options
) => {
  const requests: Array<string> = []
  const client = createWalletClient({ account, chain: chain.chain, transport: http(chain.rpcUrl, { retryCount: 0 }) })
    .extend(publicActions)
  const node = (method: string, params: ReadonlyArray<unknown> = []) =>
    client.request({ method, params } as never) as Promise<unknown>
  const chainId = toHex(options.chainId ?? chain.chainId)
  const bundles = new Map<string, { readonly ok: boolean; readonly hashes: ReadonlyArray<Hex> }>()

  type Call = { readonly to: Address; readonly data?: Hex; readonly value?: Hex; readonly gas?: Hex }
  const send = (call: Call) =>
    client.sendTransaction({
      to: call.to,
      data: call.data ?? "0x",
      value: hexToBigInt(call.value ?? "0x0"),
      ...(call.gas === undefined ? {} : { gas: hexToBigInt(call.gas) })
    })
  // A loaded node can answer `null` for a receipt it just mined, so the wallet waits for it as a real one would.
  const receipt = async (hash: Hex) => {
    await client.waitForTransactionReceipt({ hash, pollingInterval: 50 })

    return node("eth_getTransactionReceipt", [hash]) as Promise<{ readonly status: Hex }>
  }

  const handlers: Record<string, (params: ReadonlyArray<any>) => Promise<unknown>> = {
    eth_chainId: async () => chainId,
    eth_accounts: async () => [account.address],
    eth_requestAccounts: async () => [account.address],
    wallet_switchEthereumChain: async ([{ chainId: wanted }]) => {
      if (wanted === chainId) return null
      throw Object.assign(new Error("the wallet does not switch chains"), { code: 4902 })
    },
    eth_sendTransaction: async ([call]) => send(call),
    eth_signTypedData_v4: async ([, typed]) => {
      // JSON carries integers as strings; viem signs bigints.
      const parsed = JSON.parse(typed) as TypedDataDefinition & { readonly types: Record<string, ReadonlyArray<any>> }
      const fields = parsed.types[parsed.primaryType as string] ?? []
      const message = Object.fromEntries(
        Object.entries(parsed.message as Record<string, unknown>).map(([key, value]) => {
          const type = fields.find((field) => field.name === key)?.type as string | undefined

          return [key, type?.includes("int") ? BigInt(value as string) : value]
        })
      )

      return account.signTypedData({
        ...parsed,
        domain: { ...parsed.domain, chainId: BigInt(parsed.domain?.chainId ?? 0) },
        message
      } as never)
    },
    wallet_getCapabilities: async () => ({
      [chainId]: {
        atomic: { status: options.atomic ? "supported" : "unsupported" },
        ...(options.paymaster === true ? { paymasterService: { supported: true } } : {})
      }
    }),
    wallet_sendCalls: async ([{ calls }]) => {
      const snapshot = await node("evm_snapshot")
      const hashes: Array<Hex> = []
      let ok = true
      for (const call of calls as ReadonlyArray<Call>) {
        const hash = await send(call).catch(() => undefined)
        if (hash === undefined || (await receipt(hash)).status !== "0x1") {
          ok = false
          break
        }
        hashes.push(hash)
      }
      if (!ok) await node("evm_revert", [snapshot])

      const id = keccak256(toHex(`${bundles.size}:${hashes.join("")}`))
      bundles.set(id, { ok, hashes: ok ? hashes : [] })

      return { id }
    },
    wallet_getCallsStatus: async ([id]) => {
      const bundle = bundles.get(id)
      if (bundle === undefined) throw Object.assign(new Error(`unknown bundle ${id}`), { code: 5730 })

      return {
        version: "2.0.0",
        id,
        chainId,
        atomic: true,
        status: bundle.ok ? 200 : 500,
        receipts: await Promise.all(bundle.hashes.map((hash) => receipt(hash)))
      }
    }
  }

  return {
    requests,
    transport: custom({
      request: async ({ method, params }: { readonly method: string; readonly params?: ReadonlyArray<unknown> }) => {
        requests.push(method)
        const handler = handlers[method]

        return handler === undefined ? node(method, params) : handler(params ?? [])
      }
    }, { retryCount: 0 })
  }
}
