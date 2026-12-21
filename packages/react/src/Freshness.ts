/**
 * How fresh a cached read stays: when it counts as stale, how long it outlives its last reader, and when it reads
 * again on its own.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Duration from "effect/Duration"

/**
 * How fresh a cached read stays. Set it on `EnsforgeProvider` for every read below, or on one hook.
 *
 * **Example** (Reads that stay fresh for a minute)
 *
 * ```ts import.meta.vitest
 * import type { Freshness } from "@ensforge/react"
 *
 * const freshness: Freshness.Freshness = { staleTime: "1 minute", idleTTL: "5 minutes" }
 *
 * freshness.staleTime // => "1 minute"
 * ```
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Freshness {
  /**
   * How long a value counts as fresh: a hook that mounts, or a window that regains focus, within it shows the value
   * without reading again; after it, the value shows while the read runs again. Without it, a value hydrated from the
   * server reads again once 30 seconds old, and a failed read reads again on every mount.
   */
  readonly staleTime?: Duration.Input | undefined
  /**
   * How long a read stays cached once no hook reads it; `"forever"` keeps it.
   *
   * @default "1 minute"
   */
  readonly idleTTL?: Duration.Input | "forever" | undefined
  /** Read again this often while a hook reads it. */
  readonly refetchInterval?: Duration.Input | undefined
  /**
   * Read again when the window regains focus.
   *
   * @default false
   */
  readonly refreshOnWindowFocus?: boolean | undefined
}
