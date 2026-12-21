/**
 * The bigname indexer (`api.bigname.sh`), the indexer the ENS app reads: ENSv1 and ENSv2 names, records, subnames,
 * history, permissions, registries and resolvers, and answers verified on-chain.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Indexer from "./Indexer.ts"
import * as rest from "./internal/indexer/rest/rest.ts"

/**
 * Options for `IndexerBigname.make`, which `IndexerGoldsky.make` shares except `cache`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Options {
  /**
   * The base URL of a server with the same API: self-hosted, or a proxy. The API's version path (`/v1` for bigname,
   * `/v2` for Goldsky) is added unless the URL ends with one.
   *
   * @default the public host of the client's chain
   */
  readonly url?: string | undefined
  /** Headers sent with every request, such as an API key. */
  readonly headers?: Readonly<Record<string, string>> | undefined
  /**
   * The `fetch` requests are sent with.
   *
   * @default globalThis.fetch
   */
  readonly fetch?: typeof globalThis.fetch | undefined
  /**
   * Milliseconds per request before it is retried or fails.
   *
   * @default 15_000
   */
  readonly timeout?: number | undefined
  /**
   * Retries of requests that time out, fail on the network, are rate limited (`429`), answer `408`, `502`, `503`,
   * `504`, or bigname's `stale`. `Retry-After` is honoured.
   *
   * @default 2
   */
  readonly retryCount?: number | undefined
  /**
   * Revalidate repeated reads with ETags: an unchanged answer comes back as `304` and is read from memory.
   *
   * @default false
   */
  readonly cache?: boolean | undefined
}

/**
 * Makes a bigname indexer.
 *
 * **Details**
 *
 * - The public hosts are `https://api.bigname.sh` for mainnet and `https://sepolia.api.bigname.sh` for Sepolia.
 *   Other chains need `url`.
 * - Answers can be read at a snapshot (`at`), and at `safe` or `finalized` finality.
 * - What it serves is read from its `/status` and `/namespaces` routes on first use, and cached: five minutes for
 *   `/status`, an hour for a namespace. A client on another chain, or a namespace it does not index yet (Basenames,
 *   at the time of writing), fails with `IndexerError` (`IndexerUnsupported`), so `IndexerFallback` moves on.
 * - The caches belong to the indexer value: clients made with the same value share them.
 *
 * **Example** (Reading through bigname)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const name = await Indexer.getName(ens, { name: "nick.eth" })
 * ```
 *
 * **Example** (A self-hosted bigname)
 *
 * ```ts
 * import { IndexerBigname } from "@ensforge/sdk"
 *
 * const indexer = IndexerBigname.make({ url: "https://bigname.internal", headers: { authorization: token } })
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const make = (options: Options = {}): Indexer.Indexer =>
  rest.make({
    ...options,
    id: "bigname",
    version: "/v1",
    hosts: { 1: "https://api.bigname.sh", 11155111: "https://sepolia.api.bigname.sh" },
    features: { snapshots: true, finality: true, resolversByRoleHolder: true }
  })
