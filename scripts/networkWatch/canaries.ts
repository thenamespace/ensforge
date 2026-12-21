import * as Dns from "@ensforge/sdk/Dns"
import * as Ensforge from "@ensforge/sdk/Ensforge"
import * as Indexer from "@ensforge/sdk/Indexer"
import * as IndexerBigname from "@ensforge/sdk/IndexerBigname"
import * as IndexerGoldsky from "@ensforge/sdk/IndexerGoldsky"
import type * as IndexerModel from "@ensforge/sdk/IndexerModel"
import * as Name from "@ensforge/sdk/Name"
import * as PrimaryName from "@ensforge/sdk/PrimaryName"
import * as Records from "@ensforge/sdk/Records"
import * as Resolver from "@ensforge/sdk/Resolver"
import * as Effect from "effect/Effect"
import { type Address, http, isAddressEqual } from "viem"
import { base, mainnet, sepolia } from "viem/chains"

import { read } from "./chain.ts"
import type { Finding } from "./report.ts"

// Reads through the sdk itself on the live networks: the profiles can match the chains while ENS, a gateway or an
// indexer changes what a read returns.

const vitalik = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"

/** The most blocks bigname's mainnet host may lag before the watch reports it (about an hour). */
export const maxLagBlocks = 300

/** What is wrong with an indexer's status for `chainId`, or `undefined` when it is fresh. */
export const staleness = (status: IndexerModel.IndexerStatus, chainId: number): string | undefined => {
  const chain = status.chains[chainId]
  if (chain === undefined) return `reports no status for chain ${chainId}`
  if (chain.status === "stale") return "reports itself stale"
  if (chain.lagBlocks !== null && chain.lagBlocks > maxLagBlocks) {
    return `lags ${chain.lagBlocks} blocks, more than ${maxLagBlocks}`
  }

  return undefined
}

/** The names whose indexed owner and resolver the watch compares with the chain's: nick.eth migrated to ENSv2, the rest are ENSv1. */
export const comparedNames: ReadonlyArray<string> = ["nick.eth", "vitalik.eth", "ens.eth", "raffy.eth"]

/**
 * How bigname's owner and resolver of a name differ from the chain's at the block bigname indexed, or `undefined`
 * when they agree. Expiries are not compared: for an ENSv1 name bigname's top-level fields describe its ENSv2
 * reservation (KL-58), so its resolver is the ENSv1 one bigname reports beside them.
 */
export const indexerDifference = (
  indexed: IndexerModel.IndexedNameDetail | null,
  chain: Pick<Name.State, "owner" | "resolver" | "status">
): string | undefined => {
  if (indexed === null) {
    return chain.status === "available"
      ? undefined
      : `is not indexed, the chain says ${chain.status}`
  }

  const same = (a: Address | null | undefined, b: Address | null) =>
    a === null || a === undefined || b === null ? (a ?? null) === b : isAddressEqual(a, b)
  const v1 = indexed.authority === "ensV1" || indexed.authority === "ensV0"
  const resolver = v1 ? indexed.ensV1?.resolver?.address : indexed.resolver?.address
  const differences = [
    ...same(indexed.owner, chain.owner) ? [] : [`owner ${indexed.owner}, chain ${chain.owner}`],
    ...same(resolver, chain.resolver) ? [] : [`resolver ${resolver ?? null}, chain ${chain.resolver}`]
  ]

  return differences.length === 0 ? undefined : differences.join("; ")
}

/**
 * The canary reads: names, records, primary names, resolvers and DNS on mainnet and Sepolia, the freshness of the
 * bigname and Goldsky indexers, and bigname's owners and resolvers against the chain's. Ethereum's reads use `urls` when set, and every other chain its public RPC.
 */
export const canaryFindings = (
  urls: { readonly mainnet: string | undefined; readonly sepolia: string | undefined }
): Effect.Effect<ReadonlyArray<Finding>> => {
  const ens = Ensforge.make({ chain: mainnet, transports: { [mainnet.id]: http(urls.mainnet), [base.id]: http() } })
  const testnet = Ensforge.make({ chain: sepolia, transports: { [sepolia.id]: http(urls.sepolia) } })
  const bigname = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
  const bignameSepolia = Ensforge.make({ chain: sepolia, indexer: IndexerBigname.make() })
  const goldsky = Ensforge.make({ chain: mainnet, indexer: IndexerGoldsky.make() })

  const registered = (info: Name.State) =>
    info.status !== "registered" || info.owner === null ? `is ${info.status}, owner ${info.owner}` : undefined

  return Effect.all([
    read("canary", "Name.get nick.eth on mainnet", () => Name.get(ens, { name: "nick.eth" }), registered),
    read("canary", "Name.get nick.eth on Sepolia", () => Name.get(testnet, { name: "nick.eth" }), registered),
    read(
      "canary",
      "Records.get nick.eth on mainnet",
      () => Records.get(ens, { name: "nick.eth", texts: ["url"], addresses: ["eth"] }),
      (records) =>
        records.texts.url === null || records.addresses.eth === null ? "has no url text or ETH address" : undefined
    ),
    read(
      "canary",
      "Name.get jesse.base.eth through the Basenames gateway",
      () => Name.get(ens, { name: "jesse.base.eth" }),
      (info) => info.kind === "l2" ? undefined : `is ${info.kind}, not l2`
    ),
    read(
      "canary",
      "Records.get jesse.base.eth through the Basenames gateway",
      () => Records.get(ens, { name: "jesse.base.eth", addresses: ["eth"] }),
      (records) => records.addresses.eth === null ? "has no ETH address" : undefined
    ),
    read(
      "canary",
      "PrimaryName.get of vitalik.eth's address",
      () => PrimaryName.get(ens, { address: vitalik }),
      (name) => name === "vitalik.eth" ? undefined : `is ${name}`
    ),
    // Whether the address has a Base primary name changes with its owner; the read only has to succeed.
    read(
      "canary",
      "PrimaryName.get of vitalik.eth's address on Base",
      () => PrimaryName.get(ens, { address: vitalik, coin: { chainId: base.id } }),
      () => undefined
    ),
    read(
      "canary",
      "Resolver.get raffy.eth",
      () => Resolver.get(ens, { name: "raffy.eth" }),
      (info) => info?.kind === "extended" ? undefined : `is ${info?.kind ?? "missing"}, not extended`
    ),
    read(
      "canary",
      "Dns.getStatus ens.domains",
      () => Dns.getStatus(ens, { name: "ens.domains" }),
      (status) =>
        !status.imported || !status.proofValid
          ? `reads imported ${status.imported}, proof valid ${status.proofValid}`
          : undefined
    ),
    read(
      "indexer",
      "bigname on mainnet",
      () => Indexer.getStatus(bigname),
      (status) => staleness(status, mainnet.id)
    ),
    read(
      "indexer",
      "bigname on Sepolia",
      () => Indexer.getStatus(bignameSepolia),
      (status) => staleness(status, sepolia.id)
    ),
    // Goldsky serves no snapshots (KL-47): it only has to answer.
    read("indexer", "Goldsky", () => Indexer.getStatus(goldsky), () => undefined),
    // The chain is read at the block bigname answered from, so a name that changed since is no drift.
    ...comparedNames.map((name) =>
      read("indexer", `Indexer.getName ${name} against Name.get`, async () => {
        const indexed = await Indexer.getName(bigname, { name })
        const at = indexed?.asOf?.blockNumber
        const chain = await Name.get(ens, at === undefined ? { name } : { name, blockNumber: at })

        return { indexed, chain }
      }, ({ chain, indexed }) => indexerDifference(indexed, chain))
    )
  ], { concurrency: 4 }).pipe(Effect.map((results) => results.flat()))
}
