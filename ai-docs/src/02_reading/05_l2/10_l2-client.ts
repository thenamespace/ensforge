/**
 * @title A client for L2 names
 *
 * Give the client a transport for each L2 whose names the application reads.
 * Reads stay the same: the client sends each one to the chain the name lives on.
 */
import { Ensforge } from "@ensforge/sdk"
import { http } from "viem"
import { base, celo, linea, mainnet } from "viem/chains"

export const program = async () => {
  const ens = Ensforge.make({
    chain: mainnet,
    transports: {
      [mainnet.id]: http(process.env["MAINNET_RPC_URL"]),
      // Basenames, and the Durin and Namespace names that live on Base.
      [base.id]: http(process.env["BASE_RPC_URL"]),
      [linea.id]: http(process.env["LINEA_RPC_URL"]),
      [celo.id]: http(process.env["CELO_RPC_URL"])
    },
    // Without a transport for a chain, read its names through Ethereum
    // instead of a rate-limited public RPC.
    publicRpc: false
  })

  // The L2 namespaces the deployment resolves (`basenames`, `linea`, …), and
  // where Basenames live: `base.eth` on chain 8453 on mainnet.
  const namespaces = ens.deployment.namespaces ?? {}

  return {
    namespaces: Object.keys(namespaces),
    basenames: namespaces.basenames === undefined
      ? null
      : { parent: namespaces.basenames.parent, chainId: namespaces.basenames.chainId }
  }
}
