/**
 * @title Configuring RPC for production
 *
 * Give a transport for every chain the application reads, turn off the public
 * RPC fallback so a missing one fails at startup, and tune batching and
 * CCIP-Read gateways where the defaults do not fit.
 */
import { Ensforge } from "@ensforge/sdk"
import { http } from "viem"
import { base, mainnet } from "viem/chains"

export const program = async () => {
  const ens = Ensforge.make({
    chain: mainnet,
    transports: {
      // viem's transport options apply: `timeout` per request, and
      // `retryCount` retries of a failed request before ensforge sees it.
      [mainnet.id]: http(process.env["MAINNET_RPC_URL"], { timeout: 10_000, retryCount: 3 }),
      // Names in an L2 namespace, such as Basenames, are read on their L2.
      [base.id]: http(process.env["BASE_RPC_URL"])
    },
    // Without a transport, a chain falls back to its public RPC, which is rate
    // limited. With `false`, reading a name on a chain without a transport
    // fails with `ConfigError` (`ChainNotConfigured`) instead.
    publicRpc: false,
    // Concurrent contract reads on one chain share a multicall. `wait` holds
    // the batch open for a few milliseconds to collect more reads.
    batch: { multicall: { wait: 16 } },
    // The batch gateways the Universal Resolver uses for off-chain names. Leave
    // this out to use its own. `ccipRead: false` turns off off-chain lookups.
    ...(process.env["CCIP_GATEWAY_URL"] === undefined
      ? {}
      : { ccipRead: { gatewayUrls: [process.env["CCIP_GATEWAY_URL"]] } })
  })

  // Every default is filled in on `config`.
  return { batch: ens.config.batch, ccipRead: ens.config.ccipRead }
}
