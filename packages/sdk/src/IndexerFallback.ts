/**
 * Several indexers as one: each read goes to the first indexer that can answer it.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Arr from "effect/Array"

import type * as Indexer from "./Indexer.ts"
import * as internal from "./internal/indexer/fallback.ts"

/**
 * The failures after which `IndexerFallback` asks the next indexer: `IndexerUnavailable`, `IndexerRateLimited`,
 * `IndexerUnsupported` and `IndexerBehind`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason = "unavailable" | "rateLimited" | "unsupported" | "behind"

/**
 * Options for `IndexerFallback.make`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Options {
  /**
   * The failures after which the next indexer is asked.
   *
   * @default ["unavailable", "rateLimited", "unsupported", "behind"]
   */
  readonly on?: ReadonlyArray<Reason> | undefined
}

/**
 * Makes an indexer that asks several indexers in order.
 *
 * **Details**
 *
 * - The next indexer is asked when one is unavailable, rate limiting, behind, or does not serve the read or its
 *   namespace; `on` narrows this. Not found is an answer, and is not asked again.
 * - Every answer reports the indexer that gave it (`indexer`).
 * - Cursors and `asOfToken`s are tagged with the indexer that issued them, so the next page and snapshot reads go
 *   back to that indexer only.
 * - When every indexer fails, the read fails with the last failure that was not `IndexerUnsupported`.
 * - Throws `TypeError` for an indexer ensforge did not make.
 *
 * **Example** (A custom indexer first, then a public one)
 *
 * ```ts import.meta.vitest
 * import { Effect } from "effect"
 * import { Ensforge, Indexer, IndexerFallback } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const down = Indexer.fromPromise({
 *   id: "down",
 *   getStatus: () => Promise.reject(new Error("connection refused"))
 * })
 * const up = Indexer.make({ id: "up", getStatus: () => Effect.succeed({ status: "ready", chains: {} }) })
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerFallback.make([down, up]) })
 *
 * const status = await Indexer.getStatus(ens)
 * status.indexer // => "up"
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const make: (indexers: Arr.NonEmptyReadonlyArray<Indexer.Indexer>, options?: Options) => Indexer.Indexer =
  internal.make
