import type * as Ensforge from "@ensforge/sdk/Ensforge"
import * as Arr from "effect/Array"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Predicate from "effect/Predicate"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"

import type * as Freshness from "../Freshness.ts"
import * as Read from "../Read.ts"
import { whileAccount } from "./account.ts"
import { resultSchema } from "./codec.ts"
import { type Settings, settingsOf, withFreshness } from "./freshness.ts"
import { runtimeFor } from "./runtime.ts"
import { serverGate } from "./server.ts"
import { reactivity, reactivityKeys, type Subjects, subjectsOf } from "./subjects.ts"

const TypeId = "~@ensforge/react/internal/readAtom/ReadInput" as const

// The identity of a read atom: its cache key (client, read and options), plus the freshness of a hook's view. Clients
// that answer alike share reads, since the key names the client by `Ensforge.cacheKey`, not by object.
interface ReadInput extends Equal.Equal {
  readonly [TypeId]: typeof TypeId
  readonly client: Ensforge.Ensforge
  readonly read: Read.Read.Any
  readonly options: unknown
  readonly key: string
  readonly settings: Settings | undefined
  readonly id: string
}

const InputProto = {
  [TypeId]: TypeId,
  [Equal.symbol](this: ReadInput, that: unknown): boolean {
    // The read by reference too: reads made again under one key (a module reloaded in development) get new atoms.
    return Predicate.hasProperty(that, TypeId) && (that as ReadInput).read === this.read &&
      (that as ReadInput).id === this.id
  },
  [Hash.symbol](this: ReadInput): number {
    return Hash.string(this.id)
  }
}

const makeInput = (
  client: Ensforge.Ensforge,
  read: Read.Read.Any,
  options: unknown,
  settings: Settings | undefined
): ReadInput => {
  const self = Object.create(InputProto)
  self.client = client
  self.read = read
  self.options = options
  self.key = Read.keyOf(read, client, options)
  // Settings hold numbers and booleans only, so their JSON is canonical.
  self.id = settings === undefined ? self.key : `${self.key}\n${JSON.stringify(settings)}`
  self.settings = settings

  return self
}

// Also refreshes a read when a write touches a subject its latest value mentions (a primary name's name, an account's
// names), on top of `subjects`, those of its options, left out here so a write refreshes it once.
const followValue = <A, E>(
  input: ReadInput,
  subjects: Subjects
) =>
(atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>): Atom.Atom<AsyncResult.AsyncResult<A, E>> =>
  Atom.transform(atom, (get) => {
    const service = AsyncResult.getOrThrow(get(reactivity))
    const own = new Set(reactivityKeys(subjects))
    let unregister: (() => void) | undefined
    const follow = (result: AsyncResult.AsyncResult<A, E>) => {
      if (!AsyncResult.isSuccess(result)) return result

      const keys = Arr.filter(
        reactivityKeys(subjectsOf(input.client, input.read, input.options, result.value)),
        (key) => !own.has(key)
      )
      unregister?.()
      unregister = service.registerUnsafe(keys, () => get.refresh(atom))

      return result
    }

    get.addFinalizer(() => unregister?.())
    get.subscribe(atom, (result) => get.setSelf(follow(result)))

    return follow(get.once(atom))
  }, { initialValueTarget: atom })

// One atom per read key, shared by every hook that reads it. It is serializable, so prefetched values hydrate into it
// and are kept on mount instead of being read again (`skipInitialRun`). The views below keep it alive.
const base = Atom.family((input: ReadInput) => {
  const subjects = subjectsOf(input.client, input.read, input.options)
  const atom = runtimeFor(input.client).atom(whileAccount(input.client)(input.read.run(input.options))).pipe(
    Atom.withReactivity(reactivityKeys(subjects)),
    followValue(input, subjects),
    Atom.setIdleTTL(0)
  )

  return Atom.serializable(atom, { key: input.key, schema: resultSchema(input.read), skipInitialRun: true })
})

// A hook's view of a read: its freshness over the shared atom, gated on the server.
const view = Atom.family((input: ReadInput) => {
  const source = base(makeInput(input.client, input.read, input.options, undefined))

  // `settings` is set on every view input.
  return serverGate(withFreshness(source, input.key, input.settings!), source)
})

/**
 * The atom of one read, cached per client (chain, account and indexer), read and options.
 *
 * **Details**
 *
 * - Every freshness gets its own atom over one shared read: one request, one cached value. Refreshing any of them
 *   refreshes the read.
 * - A write that touches a name or account in the read's options, or in its latest value, refreshes it (`invalidate`).
 * - A read of a client whose wallet switches accounts runs only while the account it is cached under is connected.
 * - A failed read is read again when it mounts again, unless `retryFailures` is `false` (Suspense reads, which wait
 *   for an error reset). A hydrated value revalidates on mount once older than 30 s, unless the freshness sets
 *   `staleTime`.
 * - On the server it shows the prefetched value, or stays loading without reading.
 *
 * @internal
 */
export const readAtom = <O, A, E>(
  client: Ensforge.Ensforge,
  read: Read.Read<O, A, E>,
  options: O,
  freshness: Freshness.Freshness,
  config?: { readonly retryFailures?: boolean | undefined } | undefined
): Atom.Atom<AsyncResult.AsyncResult<A, E>> =>
  // The family erases the read's types; `read` restores them.
  view(makeInput(client, read, options, settingsOf(freshness, config))) as Atom.Atom<AsyncResult.AsyncResult<A, E>>
