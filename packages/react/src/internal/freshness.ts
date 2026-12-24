import * as Duration from "effect/Duration"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"

import type * as Freshness from "../Freshness.ts"
import { isHydrated } from "./codec.ts"

/**
 * A freshness in one shape: durations in milliseconds, `Infinity` for never and forever. Equal freshness in any form
 * (`"30 seconds"`, `30_000`, `Duration.seconds(30)`) gives equal settings.
 *
 * @internal
 */
export interface Settings {
  readonly staleTime: number | undefined
  readonly idleTTL: number
  readonly refetchInterval: number | undefined
  readonly refreshOnWindowFocus: boolean
  /** Read a cached failure again when the read mounts again. Suspense reads wait for an error reset instead. */
  readonly retryFailures: boolean
}

// Timers overflow above 2^31 - 1 ms and fire at once: durations near it, which no page outlives, count as infinite.
const longestTimer = 2_147_000_000

const timerMillis = (duration: Duration.Input): number => {
  const millis = Duration.toMillis(duration)

  return millis > longestTimer ? Infinity : millis
}

/**
 * The settings of a freshness, with its defaults: kept for a minute once unused, no polling, no refetch on focus.
 *
 * @internal
 */
export const settingsOf = (
  freshness: Freshness.Freshness,
  options?: { readonly retryFailures?: boolean | undefined } | undefined
): Settings => ({
  staleTime: freshness.staleTime === undefined ? undefined : Duration.toMillis(freshness.staleTime),
  idleTTL: freshness.idleTTL === "forever" ? Infinity : timerMillis(freshness.idleTTL ?? "1 minute"),
  refetchInterval: freshness.refetchInterval === undefined ? undefined : timerMillis(freshness.refetchInterval),
  refreshOnWindowFocus: freshness.refreshOnWindowFocus ?? false,
  retryFailures: options?.retryFailures ?? true
})

// A hydrated value has no `staleTime` of its own: it revalidates once this old.
const hydratedStaleTime = 30_000

// What a mount does with the cached result: with `retryFailures`, a failure is read again at once, so a remount reads
// again instead of showing the old error; a hydrated value older than `hydratedStaleTime` revalidates after the read
// when the hook sets no `staleTime`. `key` is the shared read's registry key: a failure counts only when the read
// was already cached, not when it failed during this mount.
const revalidateOnMount = <A, E>(
  source: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
  key: string,
  settings: Settings
): Atom.Atom<AsyncResult.AsyncResult<A, E>> =>
  Atom.transform(source, (get) => {
    const cached = get.registry.getNodes().has(key)
    let current = get.once(source)
    if (settings.retryFailures && cached && AsyncResult.isFailure(current) && !current.waiting) {
      get.refresh(source)
      current = get.once(source)
    }
    get.subscribe(source, (value) => get.setSelf(value))

    if (
      settings.staleTime === undefined && AsyncResult.isSuccess(current) && isHydrated(current) &&
      // AsyncResult timestamps are wall-clock milliseconds, compared synchronously inside an atom.
      Date.now() - current.timestamp >= hydratedStaleTime
    ) {
      // After the read, as `Atom.swr` does, so hydration renders the server's value first.
      let active = true
      get.addFinalizer(() => (active = false))
      get.registry.schedulerAsync.makeDispatcher().scheduleTask(() => {
        if (active) get.refresh(source)
      }, 0)
    }

    return current
  })

/**
 * A hook's view of a shared read: `settings` over `source`. Refreshing the view refreshes the read.
 *
 * **Details**
 *
 * The view is the only atom with an idle TTL: it holds the read for `idleTTL` after its last reader unmounts, and the
 * atoms above it are rebuilt, and check the cached result, on every mount.
 *
 * @internal
 */
export const withFreshness = <A, E>(
  source: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
  key: string,
  settings: Settings
): Atom.Atom<AsyncResult.AsyncResult<A, E>> => {
  const held = Atom.setIdleTTL(Atom.transform(source, (get) => get(source)), settings.idleTTL)
  let atom = revalidateOnMount(held, key, settings)
  const { refetchInterval } = settings
  // An infinite interval reaches `setTimeout` as an overflow, which fires at once.
  if (refetchInterval !== undefined && Number.isFinite(refetchInterval)) atom = Atom.withRefresh(atom, refetchInterval)
  if (settings.staleTime !== undefined) {
    return Atom.swr(atom, {
      staleTime: settings.staleTime,
      revalidateOnFocus: settings.refreshOnWindowFocus,
      focusSignal: Atom.windowFocusSignal
    })
  }

  return settings.refreshOnWindowFocus ? Atom.refreshOnWindowFocus(atom) : atom
}
