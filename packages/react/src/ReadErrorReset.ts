/**
 * Error resets for Suspense reads: a failure `useSuspenseRead` threw to an error boundary is thrown again from the
 * cache until `reset` is called, then read again.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import * as Predicate from "effect/Predicate"
import * as React from "react"

import { ErrorResetContext, type ErrorResetStore, useErrorResetStore } from "./internal/errorReset.ts"

/**
 * What `ReadErrorResetBoundary` and `useReadErrorReset` give.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ReadErrorReset {
  /**
   * Makes the reads below read again the failures they threw to an error boundary. Call it when the boundary resets;
   * a failure is thrown again until then.
   */
  readonly reset: () => void
}

/**
 * Props of `ReadErrorResetBoundary`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ReadErrorResetBoundaryProps {
  /** The subtree, or a function of the reset handle, for wiring it to an error boundary. */
  readonly children: React.ReactNode | ((reset: ReadErrorReset) => React.ReactNode)
}

const resetOf = (store: ErrorResetStore): ReadErrorReset => ({
  reset: () => {
    store.epoch += 1
  }
})

/**
 * Scopes the error resets of `useSuspenseRead`, like React Query's `QueryErrorResetBoundary`.
 *
 * **When to use**
 *
 * Use with `useSuspenseRead` and an error boundary that can reset, so "try again" reads again instead of showing the
 * cached error. Place it around the error boundary and call `reset` when that boundary resets.
 *
 * **Details**
 *
 * - A failure the reads below threw to an error boundary is thrown again from the cache until `reset` is called; after
 *   that they read again.
 * - Without a boundary, `useReadErrorReset` resets every read of the app.
 *
 * **Example** (Wiring an error boundary's reset)
 *
 * ```ts
 * import { ReadErrorResetBoundary, RecordsReads, useSuspenseRead } from "@ensforge/react"
 * import { createElement, Suspense } from "react"
 * import { ErrorBoundary } from "react-error-boundary"
 *
 * const Url = (props: { readonly name: string }) =>
 *   useSuspenseRead(RecordsReads.getText, { name: props.name, key: "url" }).data
 *
 * export const Profile = (props: { readonly name: string }) =>
 *   createElement(ReadErrorResetBoundary, {
 *     children: ({ reset }) =>
 *       createElement(
 *         ErrorBoundary,
 *         { onReset: reset, fallbackRender: ({ resetErrorBoundary }) => createElement("button", { onClick: resetErrorBoundary }, "Try again") },
 *         createElement(Suspense, { fallback: "Loading" }, createElement(Url, props))
 *       )
 *   })
 * ```
 *
 * @stability stable
 * @category components
 * @since 1.3.0
 */
export const ReadErrorResetBoundary = (props: ReadErrorResetBoundaryProps): React.ReactNode => {
  const [store] = React.useState<ErrorResetStore>(() => ({ epoch: 0 }))
  const [handle] = React.useState(() => resetOf(store))

  return React.createElement(
    ErrorResetContext.Provider,
    { value: store },
    Predicate.isFunction(props.children) ? props.children(handle) : props.children
  )
}

/**
 * The reset handle of the nearest `ReadErrorResetBoundary`, or of the whole app without one. Call `reset` from an
 * error boundary's reset callback, so `useSuspenseRead` reads again.
 *
 * **Example** (A retry button)
 *
 * ```ts
 * import { useReadErrorReset } from "@ensforge/react"
 * import { createElement } from "react"
 *
 * export const Retry = (props: { readonly onRetry: () => void }) => {
 *   const { reset } = useReadErrorReset()
 *
 *   return createElement("button", { onClick: () => { reset(); props.onRetry() } }, "Try again")
 * }
 * ```
 *
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useReadErrorReset = (): ReadErrorReset => {
  const store = useErrorResetStore()

  return React.useMemo(() => resetOf(store), [store])
}
