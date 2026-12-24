import type * as Ensforge from "@ensforge/sdk/Ensforge"
import * as React from "react"

import type * as Freshness from "../Freshness.ts"
import { accountChanges } from "./account.ts"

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

const neverChanges = () => () => {}

const missingProvider = "ensforge: hooks need an EnsforgeProvider above them, or a `client` in their config"

/**
 * The client a hook uses: the one its config gives, else the nearest `EnsforgeProvider`'s. Throws a plain `Error`
 * when there is neither: a hook used without a client is a programming error, not an ENS failure.
 *
 * @internal
 */
export const useClient = (client: Ensforge.Ensforge | undefined): Ensforge.Ensforge => {
  const provided = React.useContext(EnsforgeContext)
  const chosen = client ?? provided?.client
  if (chosen === undefined) throw new Error(missingProvider)

  // Reads are cached per account, so a hook renders again when its client's wallet switches accounts.
  const account = () => chosen.account
  React.useSyncExternalStore(accountChanges(chosen) ?? neverChanges, account, account)

  return chosen
}
