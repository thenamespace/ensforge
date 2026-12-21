/**
 * Loads reads prefetched on the server into the cache of the `EnsforgeProvider` above it.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import { HydrationBoundary as AtomHydrationBoundary } from "@effect/atom-react/ReactHydration"
import * as Arr from "effect/Array"
import * as React from "react"

import type * as Prefetch from "./Prefetch.ts"

/**
 * Props of `HydrationBoundary`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface HydrationBoundaryProps {
  /** What `Prefetch.dehydrate` returned on the server. */
  readonly state?: Prefetch.DehydratedState | undefined
  readonly children?: React.ReactNode | undefined
}

/**
 * Loads the reads `Prefetch.dehydrate` sent into the cache, before its children render.
 *
 * **Details**
 *
 * - Put it below an `EnsforgeProvider`: it fills that provider's cache.
 * - Hooks below render the prefetched values on the server and while the browser hydrates, so both render the same
 *   HTML. Reads that were not prefetched render as loading on the server and read in the browser.
 * - Reads the cache does not hold yet load while rendering; reads it holds update after the render commits.
 * - Streamed reads (`resultPromise`) land when their promise settles.
 *
 * **Example** (Rendering prefetched reads)
 *
 * ```ts
 * import { EnsforgeProvider, HydrationBoundary, type Prefetch, useName } from "@ensforge/react"
 * import { createElement } from "react"
 *
 * const Owner = () => createElement("span", undefined, useName({ name: "nick.eth" }).data?.owner)
 *
 * export const App = (props: { readonly state: Prefetch.DehydratedState }) =>
 *   createElement(
 *     EnsforgeProvider,
 *     { client: ens },
 *     createElement(HydrationBoundary, { state: props.state }, createElement(Owner))
 *   )
 * ```
 *
 * @stability stable
 * @category components
 * @since 1.3.0
 */
export const HydrationBoundary = (props: HydrationBoundaryProps): React.ReactNode => {
  // Effect Atom's entries carry a brand the stable `DehydratedRead` leaves out.
  const state = React.useMemo(
    () =>
      Arr.map(props.state ?? [], (read) => ({ ...read, "~effect/reactivity/Hydration/DehydratedAtom": true as const })),
    [props.state]
  )

  return React.createElement(AtomHydrationBoundary, { state }, props.children)
}
