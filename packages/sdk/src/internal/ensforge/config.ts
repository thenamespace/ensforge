import type * as Ensforge from "../../Ensforge.ts"
import { memoryStorage } from "../plan/storage.ts"

// The IPFS Foundation rate limits `ipfs.io` by policy. It stays the default because it is the reference public
// gateway; production apps set their own.
const defaultGateways = {
  ipfs: "https://ipfs.io",
  arweave: "https://arweave.net",
  swarm: "https://api.gateway.ethswarm.org"
} as const

/**
 * Every `Config` default filled in from the options.
 *
 * @internal
 */
export const resolve = (options: Ensforge.Ensforge.Options): Ensforge.Ensforge.Config => {
  const multicall = options.batch?.multicall ?? true
  const custom = typeof multicall === "object" ? multicall : {}
  const origin = (url: string) => url.replace(/\/+$/u, "")

  return Object.freeze({
    ccipRead: options.ccipRead === false
      ? false
      : Object.freeze({ gatewayUrls: Object.freeze([...options.ccipRead?.gatewayUrls ?? []]) }),
    batch: Object.freeze({
      multicall: multicall === false ? false : Object.freeze({
        // Calldata bytes per multicall chunk: large enough for typical pages, small enough for RPC limits.
        batchSize: custom.batchSize ?? 16_384,
        wait: custom.wait ?? 0
      })
    }),
    blockTag: options.blockTag ?? "latest",
    storage: options.storage ?? memoryStorage(),
    simulate: options.simulate ?? true,
    gateways: Object.freeze({
      ipfs: origin(options.gateways?.ipfs ?? defaultGateways.ipfs),
      arweave: origin(options.gateways?.arweave ?? defaultGateways.arweave),
      swarm: origin(options.gateways?.swarm ?? defaultGateways.swarm)
    })
  })
}
