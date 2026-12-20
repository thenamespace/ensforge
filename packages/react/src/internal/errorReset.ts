import * as React from "react"

/**
 * Counts the error resets of a `ReadErrorResetBoundary`, or of the whole app: a failure thrown before the latest
 * reset is read again.
 *
 * @internal
 */
export interface ErrorResetStore {
  epoch: number
}

// Without a boundary, `reset` applies to every read of the app.
const appStore: ErrorResetStore = { epoch: 0 }

/** @internal */
export const ErrorResetContext = React.createContext<ErrorResetStore>(appStore)

/**
 * The store of the nearest `ReadErrorResetBoundary`, or the app's.
 *
 * @internal
 */
export const useErrorResetStore = (): ErrorResetStore => React.useContext(ErrorResetContext)
