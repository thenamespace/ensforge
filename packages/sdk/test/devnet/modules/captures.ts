import { Abis, Deployments } from "@ensforge/contracts"
import { Chain, Source } from "devnet/effect"
import { capture } from "devnet/modules/capture"
import type { Hex } from "viem"

import mainnet from "../../fixtures/gateways/mainnet.json" with { type: "json" }
import sepolia from "../../fixtures/gateways/sepolia.json" with { type: "json" }

/**
 * What `scripts devnet-capture` recorded on a network at a pinned block: the names it resolved, every `eth_call` the
 * resolutions made (CCIP-Read callbacks too), and every gateway answer.
 *
 * @internal
 */
export interface Recording {
  readonly chainId: number
  readonly blockNumber: string
  /** The pinned block's timestamp, in seconds. */
  readonly timestamp: string
  readonly names: ReadonlyArray<string>
  readonly calls: ReadonlyArray<{ readonly to: string; readonly data: string }>
  readonly answers: ReadonlyArray<{
    readonly urls: ReadonlyArray<string>
    readonly sender: string
    readonly data: string
    readonly response: string
  }>
}

/**
 * A network `Captured` copies.
 *
 * @internal
 */
export type Network = "mainnet" | "sepolia"

/**
 * The recordings, by network (`test/fixtures/gateways/<network>.json`).
 *
 * @internal
 */
export const recordings: { readonly [network in Network]: Recording } = { mainnet, sepolia }

/**
 * The chain `scripts devnet-capture` captures `network` into. Its clock starts at the pinned block's time, and the
 * copy keeps it: signed gateway answers stay unexpired and DNSSEC signatures already valid, however long ago they
 * were recorded.
 *
 * @internal
 */
export const captureChain = (network: Network) =>
  Chain.ethereum({
    chainId: recordings[network].chainId,
    anvil: { chain: { genesisTimestamp: BigInt(recordings[network].timestamp) }, mining: { mode: "auto" } }
  })

/**
 * A chain that starts from the committed copy of `network` (`test/devnet/captured/<network>.state.json.gz`).
 *
 * @internal
 */
export const capturedChain = (network: Network) =>
  Chain.ethereum({
    chainId: recordings[network].chainId,
    source: Source.state(new URL(`../captured/${network}.state.json.gz`, import.meta.url).pathname),
    anvil: { mining: { mode: "auto" } }
  })

/**
 * Copies what the recorded calls read on `network` at the pinned block, and checks that each recorded call gives the
 * source's result on the copy. Only `scripts devnet-capture` runs it, with the network's RPC URL in
 * `ENSFORGE_MAINNET_RPC_URL` or `ENSFORGE_SEPOLIA_RPC_URL`.
 *
 * @internal
 */
export const captureOf = <const N extends Network>(network: N) => {
  const recording = recordings[network]

  return capture({
    name: `${network}State`,
    chains: [network],
    fork: {
      // Read only when capturing; the URL is never part of the cache key.
      // oxlint-disable-next-line effecttsgo/process-env
      url: process.env[network === "mainnet" ? "ENSFORGE_MAINNET_RPC_URL" : "ENSFORGE_SEPOLIA_RPC_URL"] ?? "",
      blockNumber: BigInt(recording.blockNumber)
    },
    samples: recording.calls.map((call, index) => ({
      label: `call ${index}`,
      to: call.to as Hex,
      data: call.data as Hex
    })),
    contracts: {
      universalResolver: {
        address: (network === "mainnet" ? Deployments.mainnet : Deployments.sepolia).v2.contracts.universalResolver,
        abi: Abis.v2.universalResolver
      }
    }
  })
}
