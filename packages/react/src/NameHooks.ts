/**
 * Hooks that read names.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import { useAtomRefresh, useAtomValue } from "@effect/atom-react/Hooks"
import type * as Name from "@ensforge/sdk/effect/Name"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseName from "@ensforge/sdk/Name"
import type * as Records from "@ensforge/sdk/Records"
import * as Option from "effect/Option"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"

import { useClient } from "./internal/context.ts"
import { errorOf } from "./internal/result.ts"
import { watchAtom } from "./internal/watchAtom.ts"
import * as NameReads from "./NameReads.ts"
import { type ReadConfig, type ReadResult, useRead } from "./ReadHooks.ts"

/**
 * Reads a name's state: owner, manager, expiry, resolver and registry, on ENSv1 or ENSv2.
 *
 * @see `Name.get`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useName = (
  options: PromiseName.get.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<Name.State, EnsforgeError.EnsforgeError> => useRead(NameReads.get, options, config)

const unwatched = Atom.make(AsyncResult.initial<never, never>(false))

/**
 * Watches a name and returns its latest change: its state, the records asked for and its primary name, as blocks
 * arrive. Cached reads of the name refresh with it.
 *
 * **When to use**
 *
 * Use when a page shows a name that can change outside the app, such as a transaction its owner sends elsewhere.
 * Reads already refresh after the app's own writes.
 *
 * **Details**
 *
 * - `data` is `Name.Change`: the state when the watch starts, then each change, with `changed` saying what changed.
 * - Each change also refreshes the cached chain reads of the name and of the accounts that held it, so `useName`,
 *   `useRecords` and the owner's `usePrimaryName` show it too.
 * - Components watching the same name with the same options share one watch. It stops when the last one unmounts.
 * - A failure ends the watch with `status: "error"`; `refresh` starts it again.
 * - `undefined` options, or `enabled: false`, leave it `idle` without watching. It does not run on the server.
 *
 * **Example** (A name's owner, live)
 *
 * ```ts
 * import { useWatchName } from "@ensforge/react"
 *
 * export const Owner = (props: { readonly name: string }) => {
 *   const { data } = useWatchName({ name: props.name, records: { texts: ["url"] } })
 *
 *   return data === undefined ? "Loading" : `${data.state.owner} ${data.records?.texts.url ?? ""}`
 * }
 * ```
 *
 * @see `Name.watch`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useWatchName = <const S extends Records.Selection = {}>(
  options: Name.watch.Options<S> | undefined,
  config?: Pick<ReadConfig, "enabled" | "client"> | undefined
): ReadResult<Name.Change<S>, EnsforgeError.EnsforgeError> => {
  const client = useClient(config?.client)
  const atom: Atom.Atom<AsyncResult.AsyncResult<Name.Change<S>, EnsforgeError.EnsforgeError>> =
    (config?.enabled ?? true) && options !== undefined ? watchAtom(client, options) : unwatched
  const result = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  // A running watch is always waiting for the next change: only its first answer counts as loading.
  const data = Option.getOrUndefined(AsyncResult.value(result))

  return {
    data,
    error: errorOf(result),
    status: AsyncResult.isFailure(result)
      ? "error"
      : data !== undefined
      ? "success"
      : result.waiting
      ? "loading"
      : "idle",
    isLoading: data === undefined && result.waiting,
    isRefreshing: false,
    refresh
  }
}
