/**
 * Server rendering: read on the server, then send what was read to the browser, which renders it without reading
 * again. No React code: import it from server components, loaders and route handlers.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Ensforge from "@ensforge/sdk/Ensforge"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as Hydration from "effect/reactivity/Hydration"
import * as Result from "effect/Result"

import { readAtom } from "./internal/readAtom.ts"
import { runPromise } from "./internal/run.ts"
import type * as Read from "./Read.ts"

const TypeId = "~@ensforge/react/Prefetch" as const

/**
 * The reads of one server render. Make one per request with `make`, read into it with `read`, and send it to the
 * browser with `dehydrate`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Prefetch extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: typeof TypeId
}

// A prefetch holds the Effect Atom registry its reads run in; the stable type does not show it.
interface PrefetchImpl extends Prefetch {
  readonly registry: AtomRegistry.AtomRegistry
}

/**
 * One read sent from the server: the read's cache key, its value as JSON, and when it was read. A read still loading
 * when a streaming `dehydrate` ran carries `resultPromise` instead, which settles with its value.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface DehydratedRead {
  readonly key: string
  readonly value: unknown
  readonly dehydratedAt: number
  readonly resultPromise?: Promise<unknown>
}

/**
 * The reads `dehydrate` sends to `HydrationBoundary`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface DehydratedState extends ReadonlyArray<DehydratedRead> {}

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  toJSON(this: PrefetchImpl) {
    return { _id: "Prefetch", reads: this.registry.getNodes().size }
  }
}

/**
 * Checks whether a value is a `Prefetch`.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isPrefetch = (u: unknown): u is Prefetch => Predicate.hasProperty(u, TypeId)

/**
 * Makes an empty prefetch for one server render.
 *
 * **Gotchas**
 *
 * - Make one per request. A prefetch shared between requests keeps every read it ever made, and sends them all.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const make = (): Prefetch => {
  const self = Object.create(Proto)
  self.registry = AtomRegistry.make()

  return self
}

// `make` is the only way to get a `Prefetch`, and it always sets the registry.
const registryOf = (self: Prefetch): AtomRegistry.AtomRegistry => (self as PrefetchImpl).registry

/**
 * Runs a read on the server, so `dehydrate` sends its value to the browser.
 *
 * **When to use**
 *
 * Use to read on the server, in server components, loaders and `getServerSideProps`, what a page renders first.
 * Reads that are not prefetched render as loading on the server, without reading, and read in the browser.
 *
 * **Details**
 *
 * - Resolves once the read settles, and never rejects: a failed read is not sent, so the browser reads it again.
 * - The read's cache key is the one the hooks use, so `useRead(read, options)` with the same client (chain, account and
 *   indexer) and options renders the prefetched value.
 * - When streaming, do not await it: `dehydrate(prefetch, { streaming: true })` sends reads still loading as promises.
 *
 * **Example** (Prefetching a name in a Next.js page)
 *
 * ```ts
 * import { HydrationBoundary, NameReads, Prefetch } from "@ensforge/react"
 * import { createElement } from "react"
 *
 * export default async function Page(props: { readonly params: { readonly name: string } }) {
 *   const prefetch = Prefetch.make()
 *   await Prefetch.read(prefetch, ens, NameReads.get, { name: props.params.name })
 *
 *   return createElement(HydrationBoundary, { state: Prefetch.dehydrate(prefetch) }, createElement(Profile))
 * }
 * ```
 *
 * @stability stable
 * @category combinators
 * @since 1.3.0
 */
export const read = <R extends Read.Read.Any>(
  self: Prefetch,
  client: Ensforge.Ensforge,
  read: R,
  options: Read.Read.Options<R>
): Promise<void> => {
  const registry = registryOf(self)
  // No freshness: the server never polls, and the browser applies each hook's own.
  const atom = readAtom(client, read, options, {})
  // Mounted for the prefetch's lifetime, so the value is still there when `dehydrate` runs.
  registry.mount(atom)

  // A failure, defects included, stays in the registry for `dehydrate` to leave out.
  return runPromise(Effect.asVoid(Effect.exit(AtomRegistry.getResult(registry, atom, { suspendOnWaiting: true }))))
}

/**
 * The prefetched reads, for `<HydrationBoundary state={…}>`.
 *
 * **Details**
 *
 * - Values are JSON (bigints and bytes are tagged), so the state passes through server component props and loaders.
 *   Entries have no `undefined` fields, so `getServerSideProps` and `getStaticProps` can return the state as is.
 * - Failed reads are left out, so the browser reads them again.
 * - `streaming: true` also sends the reads still loading, as promises that settle with their values in the browser.
 *
 * **Gotchas**
 *
 * - Streamed state holds promises: send it with a serializer that streams them, such as React server components or
 *   TanStack Start, not `JSON.stringify`.
 *
 * **Example** (Sending a prefetched read)
 *
 * ```ts import.meta.vitest
 * import { Prefetch, Read } from "@ensforge/react"
 * import { Ensforge } from "@ensforge/sdk"
 * import { Effect } from "effect"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const greeting = Read.make({ key: "app/greeting", run: (_: { readonly name: string }) => Effect.succeed("gm") })
 *
 * const prefetch = Prefetch.make()
 * await Prefetch.read(prefetch, ens, greeting, { name: "nick.eth" })
 *
 * Prefetch.dehydrate(prefetch).map((read) => read.key) // => ['ensforge:1:::app/greeting:{"name":"nick.eth"}']
 * ```
 *
 * **Example** (Streaming reads that are still loading)
 *
 * ```ts
 * import { IndexerReads, Prefetch } from "@ensforge/react"
 *
 * const prefetch = Prefetch.make()
 * void Prefetch.read(prefetch, ens, IndexerReads.getSubnames, { name: "ens.eth" })
 *
 * const state = Prefetch.dehydrate(prefetch, { streaming: true })
 * ```
 *
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const dehydrate = (
  self: Prefetch,
  options?: { readonly streaming?: boolean | undefined } | undefined
): DehydratedState => {
  const registry = registryOf(self)
  const nodes = registry.getNodes()
  const entries = Hydration.toValues(
    Hydration.dehydrate(registry, { encodeInitialAs: options?.streaming === true ? "promise" : "ignore" })
  )

  return Arr.filterMap(entries, (entry) => {
    const value = nodes.get(entry.key)?.value()
    // A failure the codec can encode, a defect, is still not sent: the browser reads it again.
    if (AsyncResult.isAsyncResult(value) && AsyncResult.isFailure(value)) return Result.failVoid
    // `Hydration.dehydrate` sets `resultPromise: undefined` on settled reads, which Next.js props reject.
    const { resultPromise, ...settled } = entry

    return Result.succeed(resultPromise === undefined ? settled : { ...settled, resultPromise })
  })
}

/**
 * The Effect Atom registry the prefetch reads into, for `EnsforgeAtom` users.
 *
 * @stability unstable
 * @category getters
 * @since 1.3.0
 */
export const registry = (self: Prefetch): AtomRegistry.AtomRegistry => registryOf(self)
