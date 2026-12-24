import { Plan } from "@ensforge/sdk"
import { Ensforge } from "@ensforge/sdk/effect"
import { DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import * as Effect from "effect/Effect"
import { type BlockTag, custom, type EIP1193Parameters, http, type Transport } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

/**
 * The RPC at `url`, for a test that decides which requests get through: a request `before` throws or rejects on fails
 * with that error, and is not retried. The others wait for it.
 *
 * @internal
 */
export const interceptedRpc = (url: string, before: (method: string) => unknown): Transport => {
  const node = http(url)({})

  return custom({
    request: async (request: EIP1193Parameters) => {
      await before(request.method)

      return node.request(request as never)
    }
  }, { retryCount: 0 })
}

/**
 * An ensforge client on the Mainnet devnet's L1 that signs as `account`, with a plan storage of its own, and never
 * falls back to a public RPC.
 *
 * @internal
 */
export const signerOn = Effect.fnUntraced(function*(
  account: PrivateKeyAccount,
  options: { readonly blockTag?: BlockTag } = {}
) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const layer = Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    deployment: DevnetClient.deployment(l1),
    account,
    storage: Plan.memoryStorage(),
    publicRpc: false,
    ...options
  })

  return { l1, layer }
})
