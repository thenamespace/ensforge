/**
 * The atoms the hooks are built on, for apps that use Effect Atom directly: reads, paged reads and writes as atoms of
 * a registry. It follows `effect/reactivity`, which is unstable, so it may change in a minor release.
 *
 * @stability unstable
 * @since 1.3.0
 */
import type * as Ensforge from "@ensforge/sdk/Ensforge"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as Write from "@ensforge/sdk/Write"
import type * as Effect from "effect/Effect"
import type * as AsyncResult from "effect/reactivity/AsyncResult"
import type * as Atom from "effect/reactivity/Atom"
import type * as AtomRegistry from "effect/reactivity/AtomRegistry"

import type * as Freshness from "./Freshness.ts"
import type { ReadPage } from "./InfiniteRead.ts"
import { pagesAtom } from "./internal/pagesAtom.ts"
import { readAtom } from "./internal/readAtom.ts"
import * as subjects from "./internal/subjects.ts"
import { writeAtom } from "./internal/writeAtom.ts"
import type * as Read from "./Read.ts"
import type { SendOptions } from "./WriteHooks.ts"

/**
 * The atom of a read: one per client (chain, account and indexer), read and options, the same one the hooks read.
 *
 * **Details**
 *
 * - Every freshness gets its own atom over one shared read: one request, one cached value.
 * - A write sent through `write` or the write hooks refreshes it when it touches a name or account the read is about.
 *
 * **Example** (Reading a text record in a registry)
 *
 * ```ts
 * import { EnsforgeAtom, RecordsReads } from "@ensforge/react"
 * import { AtomRegistry } from "effect/reactivity"
 *
 * const registry = AtomRegistry.make()
 * const url = registry.get(EnsforgeAtom.read(ens, RecordsReads.getText, { name: "nick.eth", key: "url" }))
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 1.3.0
 */
export const read = <O, A, E>(
  client: Ensforge.Ensforge,
  read: Read.Read<O, A, E>,
  options: O,
  freshness?: Freshness.Freshness | undefined
): Atom.Atom<AsyncResult.AsyncResult<A, E>> => readAtom(client, read, options, freshness ?? {})

/**
 * The pages of a paged read, such as `IndexerReads.getSubnames`: the atom's value holds every page loaded so far, and
 * setting it to `undefined` loads the next one.
 *
 * @stability unstable
 * @category constructors
 * @since 1.3.0
 */
export const pages = <O, P extends ReadPage<unknown>, E>(
  client: Ensforge.Ensforge,
  read: Read.Read<O & { readonly cursor?: string | undefined }, P, E>,
  options: O
): Atom.Writable<Atom.PullResult<P, E>, void> => pagesAtom(client, read, options)

/**
 * Atoms of a write: `result` holds the latest send's outcome (setting an input sends it), `steps` its progress, and
 * `send` sends and settles with its own outcome.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface WriteAtoms<Input, A, E> {
  /** The latest send's outcome. Setting an input sends it; `Atom.Reset` clears the outcome and the steps. */
  readonly result: Atom.Writable<AsyncResult.AsyncResult<A, E>, Input | Atom.Reset>
  /** The progress of the latest send. */
  readonly steps: Atom.Atom<ReadonlyArray<Write.Write.Event>>
  /** Sends and settles with this send's own outcome, even when later sends start while it runs. */
  readonly send: (input: Input, options?: SendOptions | undefined) => Effect.Effect<A, E, AtomRegistry.AtomRegistry>
}

/**
 * Atoms that send `Write` values with `client`. Each call makes new atoms, with their own state.
 *
 * **Details**
 *
 * - Sends never interrupt each other, and resetting `result` interrupts none. `result` and `steps` follow the latest
 *   send.
 * - Once a send succeeds, or fails after a confirmed step, the reads its plan changed refresh.
 *
 * @stability unstable
 * @category constructors
 * @since 1.3.0
 */
export const write = (
  client: Ensforge.Ensforge
): WriteAtoms<
  Write.Write.Any | ReadonlyArray<Write.Write.Any>,
  Write.Write.Result<unknown>,
  EnsforgeError.EnsforgeError
> => writeAtom(client)

/**
 * Refreshes the cached reads in `registry` of the given names and accounts on `client`'s chain, indexer reads
 * included.
 *
 * **When to use**
 *
 * Use when something other than ensforge changed a name, such as a transaction sent with another library.
 *
 * @stability unstable
 * @category combinators
 * @since 1.3.0
 */
export const invalidate = (
  registry: AtomRegistry.AtomRegistry,
  client: Ensforge.Ensforge,
  of: { readonly names?: ReadonlyArray<string> | undefined; readonly addresses?: ReadonlyArray<string> | undefined }
): void => {
  const changed = { names: of.names ?? [], addresses: of.addresses ?? [], chainId: client.chain.id }

  subjects.invalidate(registry, client, { ...changed, indexer: false })
  subjects.invalidate(registry, client, { ...changed, indexer: true })
}
