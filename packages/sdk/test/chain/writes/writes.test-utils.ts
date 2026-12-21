import { Plan } from "@ensforge/sdk"
import { Ensforge } from "@ensforge/sdk/effect"
import { DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import * as Effect from "effect/Effect"
import { http } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

/**
 * An ensforge client on the Mainnet devnet's L1 that signs as `account`, with a plan storage of its own, and never
 * falls back to a public RPC.
 *
 * @internal
 */
export const signerOn = Effect.fnUntraced(function*(account: PrivateKeyAccount) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const layer = Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    deployment: DevnetClient.deployment(l1),
    account,
    storage: Plan.memoryStorage(),
    publicRpc: false
  })

  return { l1, layer }
})
