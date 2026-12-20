import { Ensforge } from "@ensforge/sdk"
import { Mainnet } from "@ensforge/sdk/test/devnet"
import { toDeployment } from "@ensforge/sdk/test/devnet/deployment"
import { Devnet } from "devnet/effect"
import * as Effect from "effect/Effect"
import { http } from "viem"

/**
 * A Promise client on the Mainnet devnet's L1 that never falls back to a public RPC, as `EnsforgeProvider` takes one.
 * `options` adds to it, such as a signer.
 *
 * @internal
 */
export const mainnetClient = (options?: Partial<Ensforge.Ensforge.Options>) =>
  Effect.map(Devnet.chain(Mainnet, "l1"), (l1) => ({
    l1,
    client: Ensforge.make({
      chain: l1.chain,
      transports: { [l1.chainId]: http(l1.rpcUrl) },
      deployment: toDeployment(l1),
      publicRpc: false,
      ...options
    })
  }))
