/**
 * @title Making a client from a viem client
 *
 * Reuse a viem client the application already has. Its chain selects the ENS
 * deployment, and its transport reads that chain.
 */
import { Ensforge } from "@ensforge/sdk"
import { createPublicClient, http } from "viem"
import { base, mainnet } from "viem/chains"

export const program = async () => {
  const publicClient = createPublicClient({ chain: mainnet, transport: http(process.env["MAINNET_RPC_URL"]) })

  // The other options of `Ensforge.make` still apply, except `chain` and
  // `wallet`: those come from the viem client. A wallet client with an
  // account signs writes too.
  const ens = Ensforge.fromViem(publicClient, {
    transports: { [base.id]: http(process.env["BASE_RPC_URL"]) }
  })

  return ens.chain.id
}
