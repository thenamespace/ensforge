/**
 * The Goldsky-hosted ENS indexer (`ens-api.goldsky.com`), which serves bigname's REST API with fewer fields, and
 * Basenames.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Indexer from "./Indexer.ts"
import type * as IndexerBigname from "./IndexerBigname.ts"
import * as rest from "./internal/indexer/rest/rest.ts"

/**
 * Options for `IndexerGoldsky.make`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Options = Omit<IndexerBigname.Options, "cache">

/**
 * Makes a Goldsky indexer.
 *
 * **Details**
 *
 * - The public host is `https://ens-api.goldsky.com`, for mainnet. Other chains need `url`.
 * - It reads only the latest state: `at` and `finality` other than `latest` fail with `IndexerError`
 *   (`IndexerUnsupported`), and so does `Indexer.getResolvers`.
 * - Some fields bigname fills come back `null`; `unsupportedFields` lists them when Goldsky says so.
 *
 * **Example** (bigname first, Goldsky for what bigname does not serve)
 *
 * ```ts
 * import { Ensforge, IndexerBigname, IndexerFallback, IndexerGoldsky } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const indexer = IndexerFallback.make([IndexerBigname.make(), IndexerGoldsky.make()])
 * const ens = Ensforge.make({ chain: mainnet, indexer })
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const make = (options: Options = {}): Indexer.Indexer =>
  rest.make({
    ...options,
    id: "goldsky",
    version: "/v2",
    hosts: { 1: "https://ens-api.goldsky.com" },
    features: { snapshots: false, finality: false, resolversByRoleHolder: false }
  })
