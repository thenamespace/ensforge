/**
 * Hooks that read with any `Read`: cached, shared between components, kept fresh, refreshed after writes, with
 * Suspense and server rendering.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import { useAtomRefresh, useAtomSuspense, useAtomValue } from "@effect/atom-react/Hooks"
import { RegistryContext } from "@effect/atom-react/RegistryContext"
import type * as Ensforge from "@ensforge/sdk/Ensforge"
import * as Arr from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as Rec from "effect/Record"
import * as React from "react"

import type * as Freshness from "./Freshness.ts"
import { EnsforgeContext, useClient } from "./internal/context.ts"
import { useErrorResetStore } from "./internal/errorReset.ts"
import { readAtom } from "./internal/readAtom.ts"
import { errorOf } from "./internal/result.ts"
import { runPromise } from "./internal/run.ts"
import { invalidate } from "./internal/subjects.ts"
import type * as Read from "./Read.ts"

/**
 * Settings of a read hook: its freshness, whether it runs, and the client to read with.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ReadConfig extends Freshness.Freshness {
  /**
   * Run the read. `undefined` options also disable it, such as until a name is typed.
   *
   * @default true
   */
  readonly enabled?: boolean | undefined
  /** The client to read with instead of the provider's. */
  readonly client?: Ensforge.Ensforge | undefined
}

/**
 * What a read hook returns.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ReadResult<A, E> {
  /** The latest value, kept while the read reads again. */
  readonly data: A | undefined
  /** The read's error when it failed: its typed failure, the value the sdk's Promise API rejects with. */
  readonly error: E | undefined
  /** `idle` while disabled, `loading` until the first answer, then `success` or `error`. */
  readonly status: "idle" | "loading" | "success" | "error"
  /** No answer yet, and reading. */
  readonly isLoading: boolean
  /** Reading again, with the previous answer shown. */
  readonly isRefreshing: boolean
  /** Reads again. */
  readonly refresh: () => void
}

/**
 * What `useSuspenseRead` returns: the value is always there.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface SuspenseReadResult<A> {
  readonly data: A
  /** Reading again, with the current value shown. */
  readonly isRefreshing: boolean
  /** Reads again. */
  readonly refresh: () => void
}

// The client and freshness of a read hook: its config over the provider's. Fields a config leaves `undefined` keep the
// provider's defaults.
const useReadContext = (config: ReadConfig | undefined) => {
  const { client: own, enabled, ...freshness } = config ?? {}
  const client = useClient(own)
  const defaults = React.useContext(EnsforgeContext)?.defaults ?? {}

  return {
    client,
    enabled: enabled ?? true,
    freshness: {
      ...defaults,
      ...Rec.filter(freshness as Readonly<Record<string, unknown>>, Predicate.isNotUndefined)
    } as Freshness.Freshness
  }
}

const toReadResult = <A, E>(result: AsyncResult.AsyncResult<A, E>, refresh: () => void): ReadResult<A, E> => ({
  data: Option.getOrUndefined(AsyncResult.value(result)),
  error: errorOf(result),
  status: AsyncResult.isSuccess(result)
    ? "success"
    : AsyncResult.isFailure(result)
    ? "error"
    : result.waiting
    ? "loading"
    : "idle",
  isLoading: AsyncResult.isInitial(result) && result.waiting,
  isRefreshing: !AsyncResult.isInitial(result) && result.waiting,
  refresh
})

const idle = Atom.make(AsyncResult.initial<never, never>(false))

/**
 * Reads with any `Read` and keeps the answer fresh.
 *
 * **When to use**
 *
 * Use to read with any read: the definitions ensforge ships (`RecordsReads.getText`), or your own `Read.make`. Named hooks
 * such as `useAddress` are presets of this one.
 *
 * **Details**
 *
 * - Components reading the same read and options with clients of the same chain, account and indexer share one
 *   request and one cached answer.
 * - Unmounting keeps the answer cached for `idleTTL`; a mount within it reuses the answer, and reads a failed read
 *   again.
 * - Writes that touch a name or account in the read's options, or in its answer, read it again.
 * - `undefined` options, or `enabled: false`, leave it `idle` without reading.
 *
 * **Example** (Reading a URL)
 *
 * ```ts
 * import { RecordsReads, useRead } from "@ensforge/react"
 *
 * export const Url = (props: { readonly name: string }) => {
 *   const { data, isLoading } = useRead(RecordsReads.getText, { name: props.name, key: "url" })
 *
 *   return isLoading ? "Loading" : data ?? "No URL"
 * }
 * ```
 *
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useRead = <R extends Read.Read.Any>(
  read: R,
  options: Read.Read.Options<R> | undefined,
  config?: ReadConfig | undefined
): ReadResult<Read.Read.Success<R>, Read.Read.Error<R>> => {
  const { client, enabled, freshness } = useReadContext(config)
  const atom: Atom.Atom<AsyncResult.AsyncResult<Read.Read.Success<R>, Read.Read.Error<R>>> =
    enabled && options !== undefined ? readAtom(client, read, options, freshness) : idle
  const result = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)

  return toReadResult(result, refresh)
}

const AtomsTypeId = "~@ensforge/react/ReadHooks/Atoms" as const

// The read atoms of `useReads`, equal when they hold the same atoms, so their combined atom is built once for them.
interface Atoms extends Equal.Equal {
  readonly [AtomsTypeId]: typeof AtomsTypeId
  readonly atoms: ReadonlyArray<Atom.Atom<AsyncResult.AsyncResult<unknown, unknown>>>
}

const AtomsProto = {
  [AtomsTypeId]: AtomsTypeId,
  [Equal.symbol](this: Atoms, that: unknown): boolean {
    if (!Predicate.hasProperty(that, AtomsTypeId)) return false

    const other = (that as Atoms).atoms
    return other.length === this.atoms.length && Arr.every(this.atoms, (atom, i) => atom === other[i])
  },
  [Hash.symbol](this: Atoms): number {
    return Arr.reduce(this.atoms, 0, (hash, atom) => Hash.combine(hash, Hash.random(atom)))
  }
}

const combined = Atom.family((self: Atoms) => Atom.make((get) => Arr.map(self.atoms, (atom) => get(atom))))

/**
 * Runs several reads at once. Their RPC calls share the client's batches.
 *
 * **When to use**
 *
 * Use when the number of reads changes, such as an avatar per row. For a fixed set, separate hooks read just
 * as well.
 *
 * **Example** (Addresses of several names)
 *
 * ```ts
 * import { RecordsReads, useReads } from "@ensforge/react"
 *
 * export const Addresses = (props: { readonly names: ReadonlyArray<string> }) => {
 *   const results = useReads(props.names.map((name) => [RecordsReads.getAddress, { name }] as const))
 *
 *   return results.map((result) => result.data).join(", ")
 * }
 * ```
 *
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useReads = <const Reads extends ReadonlyArray<readonly [Read.Read.Any, unknown]>>(
  reads: Reads,
  config?: Omit<ReadConfig, "enabled"> | undefined
): { readonly [I in keyof Reads]: ReadResult<Read.Read.Success<Reads[I][0]>, Read.Read.Error<Reads[I][0]>> } => {
  const { client, freshness } = useReadContext(config)
  const registry = React.useContext(RegistryContext)
  const atoms = Arr.map(reads, ([read, options]) => readAtom(client, read, options, freshness))
  const self = Object.create(AtomsProto)
  self.atoms = atoms
  const results = useAtomValue(combined(self))

  // The tuple of results mirrors `reads`, which `map` cannot express.
  return Arr.map(results, (result, i) => toReadResult(result, () => registry.refresh(atoms[i]!))) as never
}

// Failures `useSuspenseRead` has thrown to an error boundary, with the reset count when each was first thrown: a
// render React retries before the boundary commits sees the same count and throws again; only a `reset` since reads
// again.
const thrownFailures = new WeakMap<AsyncResult.Failure<unknown, unknown>, number>()

const subscribeNothing = () => () => {}

/**
 * Reads with any `Read` and suspends until the value is there. Failures throw to the nearest error boundary.
 *
 * **When to use**
 *
 * Use with `<Suspense>` boundaries, including server-rendered pages whose reads were prefetched.
 *
 * **Details**
 *
 * - A failure is cached and thrown again until `reset` (`useReadErrorReset`, or `ReadErrorResetBoundary`) is called,
 *   which an error boundary's reset does. The read then reads again.
 * - On the server, a read that was not prefetched throws, so React renders the boundary's fallback there and the read
 *   in the browser. React reports it as a recoverable error.
 *
 * **Example** (A URL behind Suspense)
 *
 * ```ts
 * import { RecordsReads, useSuspenseRead } from "@ensforge/react"
 *
 * export const Url = (props: { readonly name: string }) =>
 *   useSuspenseRead(RecordsReads.getText, { name: props.name, key: "url" }).data ?? "No URL"
 * ```
 *
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useSuspenseRead = <R extends Read.Read.Any>(
  read: R,
  options: Read.Read.Options<R>,
  config?: Omit<ReadConfig, "enabled"> | undefined
): SuspenseReadResult<Read.Read.Success<R>> => {
  const { client, freshness } = useReadContext(config)
  const registry = React.useContext(RegistryContext)
  // Failures wait for a reset here, rather than being read again on every mount.
  const atom: Atom.Atom<AsyncResult.AsyncResult<Read.Read.Success<R>, Read.Read.Error<R>>> = readAtom(
    client,
    read,
    options,
    freshness,
    { retryFailures: false }
  )
  // `true` on the server, and in the browser while hydrating: both render the server's values.
  const serverValues = React.useSyncExternalStore(subscribeNothing, () => false, () => true)
  if (serverValues && AsyncResult.isInitial(Atom.getServerValue(atom, registry))) {
    throw new Error(`ensforge: ${read.key} was not prefetched, so it renders in the browser`)
  }
  let result = useAtomSuspense(atom, { includeFailure: true })
  const refresh = useAtomRefresh(atom)
  const resets = useErrorResetStore()

  const thrownAt = AsyncResult.isFailure(result) ? thrownFailures.get(result) : undefined
  if (AsyncResult.isFailure(result) && !result.waiting && thrownAt !== undefined && thrownAt < resets.epoch) {
    registry.refresh(atom)
    result = registry.get(atom) as typeof result
  }
  if (AsyncResult.isSuccess(result)) return { data: result.value, isRefreshing: result.waiting, refresh }

  if (result.waiting || AsyncResult.isInitial(result)) {
    throw runPromise(Effect.ignore(AtomRegistry.getResult(registry, atom, { suspendOnWaiting: true })))
  }
  if (!thrownFailures.has(result)) thrownFailures.set(result, resets.epoch)

  throw Cause.squash(result.cause)
}

/**
 * Returns a function that reads again every cached read of the given names and accounts, chain and indexer reads
 * alike.
 *
 * **When to use**
 *
 * Use when ensforge did not make a change, such as a transaction another app sent. Writes sent through ensforge
 * refresh their reads on their own.
 *
 * **Example** (Refreshing a name after an outside change)
 *
 * ```ts
 * import { useInvalidate } from "@ensforge/react"
 *
 * export const useOnTransfer = () => {
 *   const invalidate = useInvalidate()
 *
 *   return (name: string) => invalidate({ names: [name] })
 * }
 * ```
 *
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useInvalidate = (
  config?: { readonly client?: Ensforge.Ensforge | undefined } | undefined
): (subjects: {
  readonly names?: ReadonlyArray<string> | undefined
  readonly addresses?: ReadonlyArray<string> | undefined
}) => void => {
  const client = useClient(config?.client)
  const registry = React.useContext(RegistryContext)

  return React.useCallback((subjects) => {
    const all = { names: subjects.names ?? [], addresses: subjects.addresses ?? [], chainId: client.chain.id }
    invalidate(registry, client, { ...all, indexer: false })
    invalidate(registry, client, { ...all, indexer: true })
  }, [registry, client])
}
