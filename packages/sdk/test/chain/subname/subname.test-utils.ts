import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge } from "@ensforge/sdk/effect"
import { DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import * as Effect from "effect/Effect"
import { type Address, hexToBigInt, http, namehash } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

/**
 * An ensforge client on the Mainnet devnet's L1 that signs as `account` through an injected wallet: one that sends
 * atomic EIP-5792 bundles, or one that sends transactions one at a time. `wallet.requests` lists the methods it was
 * asked.
 *
 * @internal
 */
export const subnameSigner = Effect.fnUntraced(function*(
  account: PrivateKeyAccount,
  options: { readonly atomic: boolean } = { atomic: true }
) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const wallet = l1.wallet(account, options)
  const layer = Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    deployment: DevnetClient.deployment(l1),
    wallet: wallet.client,
    storage: Plan.memoryStorage(),
    pollingInterval: 50,
    publicRpc: false
  })

  return { l1, layer, wallet }
})

/**
 * What the ENSv1 registry and the NameWrapper hold for a name: its registry owner and resolver, and the NameWrapper's
 * `getData`.
 *
 * @internal
 */
export const v1Record = Effect.fnUntraced(function*(name: string) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const node = namehash(name)

  return yield* l1.use(async (client) => {
    const registry = { address: l1.ensV1.registry.address, abi: Abis.v1.ensRegistry } as const
    const [registryOwner, resolver, [owner, fuses, expiry]] = await Promise.all([
      client.readContract({ ...registry, functionName: "owner", args: [node] }),
      client.readContract({ ...registry, functionName: "resolver", args: [node] }),
      client.readContract({
        address: l1.ensV1.nameWrapper.address,
        abi: Abis.v1.nameWrapper,
        functionName: "getData",
        args: [hexToBigInt(node)]
      })
    ])

    return { registryOwner, resolver, wrapper: { owner: owner as Address, fuses, expiry } }
  })
})
