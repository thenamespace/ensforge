/**
 * The provider every ensforge hook reads its client from.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import { RegistryProvider } from "@effect/atom-react/RegistryContext"
import type * as Ensforge from "@ensforge/sdk/Ensforge"
import * as React from "react"

import type * as Freshness from "./Freshness.ts"
import { EnsforgeContext, useClient } from "./internal/context.ts"

/**
 * Props of `EnsforgeProvider`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface EnsforgeProviderProps {
  /** The client hooks read and write with, such as `Ensforge.make(…)`. */
  readonly client: Ensforge.Ensforge
  /** The freshness of every read below, unless a hook sets its own. */
  readonly defaults?: Freshness.Freshness | undefined
  /**
   * Make a cache for the subtree. `false` shares the cache of an outer provider, or of an Effect Atom
   * `RegistryProvider`.
   *
   * @default true
   */
  readonly registry?: boolean | undefined
  readonly children?: React.ReactNode | undefined
}

const noDefaults: Freshness.Freshness = {}

/**
 * Gives the hooks below it a client, default freshness and a cache of reads.
 *
 * **Details**
 *
 * - Hooks below read and write with `client`. A hook's `client` config overrides it.
 * - Each provider has its own cache unless `registry` is `false`. A new `client` keeps the cache: reads are keyed by
 *   `Ensforge.cacheKey`, so a client for the same chain, deployment, account, indexer and block tag
 *   reuses them.
 *
 * **Example** (Providing a client)
 *
 * ```ts
 * import { EnsforgeProvider } from "@ensforge/react"
 * import { Ensforge } from "@ensforge/sdk"
 * import { createElement } from "react"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 *
 * export const App = () => createElement(EnsforgeProvider, { client: ens }, createElement(Profile))
 * ```
 *
 * @stability stable
 * @category components
 * @since 1.3.0
 */
export const EnsforgeProvider = (props: EnsforgeProviderProps): React.ReactNode => {
  const defaults = props.defaults ?? noDefaults
  const value = React.useMemo(() => ({ client: props.client, defaults }), [props.client, defaults])
  const provided = React.createElement(EnsforgeContext.Provider, { value }, props.children)

  return props.registry === false ? provided : React.createElement(RegistryProvider, undefined, provided)
}

/**
 * The client of the nearest `EnsforgeProvider`, for calling the sdk directly.
 *
 * **Gotchas**
 *
 * - Throws an `Error` outside an `EnsforgeProvider`.
 *
 * **Example** (Sending a write with the provider's client)
 *
 * ```ts
 * import { useEnsforge } from "@ensforge/react"
 * import { Records, Write } from "@ensforge/sdk"
 *
 * const ens = useEnsforge()
 * await Write.send(ens, Records.set({ name: "alice.eth", texts: { url: "https://alice.xyz" } }))
 * ```
 *
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useEnsforge = (): Ensforge.Ensforge => useClient(undefined)
