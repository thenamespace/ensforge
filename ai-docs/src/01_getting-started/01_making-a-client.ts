/**
 * @title Making a client
 *
 * Make one client for the application and pass it to every call. The chain
 * selects the ENS deployment, and the transports say how each chain is reached.
 */
import { Ensforge } from "@ensforge/sdk"
import { http } from "viem"
import { base, mainnet } from "viem/chains"

export const program = async () => {
  const ens = Ensforge.make({
    chain: mainnet,
    // The RPC URLs come from the environment. A chain without a transport falls
    // back to its public RPC, which is rate limited.
    transports: {
      [mainnet.id]: http(process.env["MAINNET_RPC_URL"]),
      // Basenames live on Base: ensforge reads them there.
      [base.id]: http(process.env["BASE_RPC_URL"])
    }
  })

  // Making a client sends no request. Its viem clients are built on first use
  // and shared by every call, so concurrent reads share one multicall.
  return ens.deployment.name
}
