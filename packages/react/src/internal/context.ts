import type * as Ensforge from "@ensforge/sdk/Ensforge"
import * as React from "react"

import type * as Freshness from "../Freshness.ts"

/**
 * What `EnsforgeProvider` gives the hooks below it.
 *
 * @internal
 */
export interface EnsforgeContextValue {
  readonly client: Ensforge.Ensforge
  /** The freshness of every read below, unless a hook sets its own. */
  readonly defaults: Freshness.Freshness
}

/** @internal */
export const EnsforgeContext = React.createContext<EnsforgeContextValue | undefined>(undefined)

const missingProvider = "ensforge: hooks need an EnsforgeProvider above them, or a `client` in their config"

/**
 * The nearest `EnsforgeProvider`'s value. Throws a plain `Error` outside one: a hook used without a provider is a
 * programming error, not an ENS failure.
 *
 * @internal
 */
export const useEnsforgeContext = (): EnsforgeContextValue => {
  const value = React.useContext(EnsforgeContext)
  if (value === undefined) throw new Error(missingProvider)

  return value
}

/**
 * The client a hook uses: the one its config gives, else the nearest `EnsforgeProvider`'s. Throws a plain `Error`
 * when there is neither.
 *
 * @internal
 */
export const useClient = (client: Ensforge.Ensforge | undefined): Ensforge.Ensforge => {
  const provided = React.useContext(EnsforgeContext)
  const chosen = client ?? provided?.client
  if (chosen === undefined) throw new Error(missingProvider)

  return chosen
}
