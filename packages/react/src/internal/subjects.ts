import type * as Ensforge from "@ensforge/sdk/Ensforge"
import * as Name from "@ensforge/sdk/Name"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"
import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as Result from "effect/Result"
import * as Str from "effect/String"

import type * as Read from "../Read.ts"

/**
 * What a read depends on, or a write changed: names and accounts on one chain, in chain reads or indexer reads.
 *
 * @internal
 */
export interface Subjects {
  /** Normalized names. */
  readonly names: ReadonlyArray<string>
  /** Lowercase addresses. */
  readonly addresses: ReadonlyArray<string>
  /** The chain of the clients whose reads these are: the reading client's `chain.id`, an L1 for L2 primary names. */
  readonly chainId: number
  /** Indexer reads (`Indexer.*`) rather than chain reads. */
  readonly indexer: boolean
}

// Option and value fields that hold a name or an account across the sdk's reads and writes.
const nameFields = ["name", "names", "parent"] as const
const addressFields = [
  "address",
  "addresses",
  "account",
  "owner",
  "newOwner",
  "to",
  "recipient",
  "operator",
  "delegate",
  "grantee"
] as const

const strings = (value: unknown): ReadonlyArray<string> => {
  if (Predicate.isString(value)) return [value]
  if (Arr.isArray(value)) return Arr.filter(value, Predicate.isString)

  return []
}

// A name field may hold names with options of their own, as `Migration.migrate` takes them.
const namesIn = (value: unknown): ReadonlyArray<string> =>
  strings(Arr.map(Arr.ensure(value), (item) => Predicate.hasProperty(item, "name") ? item.name : item))

/**
 * The names and accounts in the fields of a read's options, a write's options or an answer. An account field may hold
 * a viem account, named by its `address`.
 *
 * @internal
 */
export const fieldSubjects = (value: unknown): Pick<Subjects, "names" | "addresses"> => {
  const fields: Readonly<Record<string, unknown>> = Predicate.isObject(value) ? value : {}

  return {
    names: Arr.flatMap(nameFields, (field) => namesIn(fields[field])),
    addresses: Arr.flatMap(addressFields, (field) => {
      const account = fields[field]

      return strings(Predicate.hasProperty(account, "address") ? account.address : account)
    })
  }
}

/**
 * The parent of each name that has one.
 *
 * @internal
 */
export const parentsOf = (names: ReadonlyArray<string>): ReadonlyArray<string> =>
  Arr.flatMap(names, (name) =>
    Result.match(Name.parse(name), {
      onFailure: () => [],
      onSuccess: ({ parent }) => parent === null ? [] : [parent]
    }))

// Names and accounts a value mentions: a name it returns (a primary name), and the names and accounts of its fields and
// list items (a name's owner, an account's names), and what a plan touches.
const valueSubjects = (value: unknown): Pick<Subjects, "names" | "addresses"> => {
  if (Predicate.isString(value)) return { names: [value], addresses: [] }
  if (Arr.isArray(value)) {
    const all = Arr.map(value, valueSubjects)

    return { names: Arr.flatMap(all, (s) => s.names), addresses: Arr.flatMap(all, (s) => s.addresses) }
  }
  if (!Predicate.isObject(value)) return { names: [], addresses: [] }

  const fields = fieldSubjects(value)
  const items = valueSubjects(Predicate.hasProperty(value, "items") && Arr.isArray(value.items) ? value.items : [])
  const touches = fieldSubjects(Predicate.hasProperty(value, "touches") ? value.touches : undefined)

  return {
    names: [...fields.names, ...items.names, ...touches.names],
    addresses: [...fields.addresses, ...items.addresses, ...touches.addresses]
  }
}

// Invalid names are left out: a read fails on them anyway, and no write can touch them.
const normalized = (subjects: Pick<Subjects, "names" | "addresses">): Pick<Subjects, "names" | "addresses"> => ({
  names: Arr.dedupe(Arr.flatMap(subjects.names, (name) => Name.isValid(name) ? [Name.normalizeUnsafe(name)] : [])),
  addresses: Arr.dedupe(Arr.map(subjects.addresses, Str.toLowerCase))
})

// Reads outside `Indexer.*` whose answer depends on what the indexer lists: they refresh once it catches up.
const indexerListed: ReadonlySet<string> = new Set(["AgentRegistration.get"])

/**
 * The subjects of a read of `client`: the names and accounts in its options, and, given its value, those the value
 * mentions, so a write to a primary name's name refreshes the primary name.
 *
 * @internal
 */
export const subjectsOf = (
  client: Ensforge.Ensforge,
  read: Read.Read.Any,
  options: unknown,
  value?: unknown
): Subjects => {
  const fromOptions = fieldSubjects(options)
  const fromValue = value === undefined ? { names: [], addresses: [] } : valueSubjects(value)

  return {
    ...normalized({
      names: [...fromOptions.names, ...fromValue.names],
      addresses: [...fromOptions.addresses, ...fromValue.addresses]
    }),
    chainId: client.chain.id,
    indexer: Str.startsWith("Indexer.")(read.key) || indexerListed.has(read.key)
  }
}

/**
 * The Reactivity keys of subjects. Flat strings: the record form also fires the bare field key, which would refresh
 * every read of any name.
 *
 * @internal
 */
export const reactivityKeys = (subjects: Subjects): ReadonlyArray<string> => {
  const scope = subjects.indexer ? "indexer" : "chain"

  return [
    ...Arr.map(subjects.names, (name) => `ensforge/${scope}/name:${subjects.chainId}:${name}`),
    ...Arr.map(subjects.addresses, (address) => `ensforge/${scope}/address:${subjects.chainId}:${address}`)
  ]
}

/**
 * The registry's `Reactivity`: the one read atoms register with (`Atom.withReactivity`) and invalidation fires. Every
 * runtime of a registry shares it.
 *
 * @internal
 */
export const reactivity: Atom.Atom<AsyncResult.AsyncResult<Reactivity.Reactivity>> = Atom.runtime(
  Layer.empty
).atom(Effect.service(Reactivity.Reactivity)).pipe(Atom.keepAlive)

/**
 * Refetches the cached reads of `subjects` in `registry`: chain reads, or indexer reads with `indexer`. Names are
 * normalized and addresses lowercased here, so callers pass them as they have them. `client` is the client of the
 * write or the caller; reads of every client on `subjects.chainId` refresh.
 *
 * @internal
 */
export const invalidate = (
  registry: AtomRegistry.AtomRegistry,
  _client: Ensforge.Ensforge,
  subjects: Subjects
): void => {
  const service = AsyncResult.getOrThrow(registry.get(reactivity))

  service.invalidateUnsafe(reactivityKeys({ ...subjects, ...normalized(subjects) }))
}
