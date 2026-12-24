import type * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Indexer from "../../Indexer.ts"
import { redactUrls } from "../errors/redact.ts"

// The public interface declares the same key (`Indexer.ts`).
const TypeId = "~@ensforge/sdk/Indexer" as const

// The methods live on the value under this key, not enumerable, so spreading and inspection never show them.
const MethodsKey = "~@ensforge/sdk/Indexer/methods" as const

/**
 * One method of an indexer, as every adapter is turned into: a query and the client's chain, to a full answer.
 *
 * @internal
 */
export type Implementation<M extends Indexer.Indexer.Method> = (
  query: Indexer.Indexer.Queries[M],
  context: Indexer.Indexer.Context
) => Effect.Effect<Indexer.Indexer.Answers[M], EnsforgeError.EnsforgeError>

/**
 * The methods an indexer serves; a missing one is a query it does not serve.
 *
 * @internal
 */
export type Implementations = { readonly [M in Indexer.Indexer.Method]?: Implementation<M> }

/**
 * Every method, in a stable order.
 *
 * @internal
 */
export const methods: ReadonlyArray<Indexer.Indexer.Method> = [
  "getName",
  "getNamesForAddress",
  "getSubnames",
  "getHistory",
  "getEvents",
  "search",
  "lookup",
  "getNamesByExpiry",
  "getPrimaryName",
  "getRecords",
  "getPermissions",
  "getRegistry",
  "getRegistryLabels",
  "getResolver",
  "getResolverLinks",
  "getResolverRoles",
  "getResolvers",
  "getNamespace",
  "getStatus"
]

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  toJSON(this: Indexer.Indexer) {
    return { _id: "Indexer", id: this.id, key: redactUrls(this.key) }
  }
}

/** @internal */
export const isIndexer = (u: unknown): u is Indexer.Indexer => Predicate.hasProperty(u, TypeId)

/**
 * An indexer from its id, its key and its methods.
 *
 * @internal
 */
export const make = (options: {
  readonly id: string
  readonly key: string
  readonly methods: Implementations
}): Indexer.Indexer => {
  const self = Object.create(Proto)
  self.id = options.id
  self.key = options.key
  Object.defineProperty(self, MethodsKey, { value: Object.freeze({ ...options.methods }) })

  return Object.freeze(self)
}

/**
 * The methods of an indexer, or `undefined` for a value `make` did not build.
 *
 * @internal
 */
export const implementationsOf = (indexer: Indexer.Indexer): Implementations | undefined =>
  Predicate.hasProperty(indexer, MethodsKey) ? indexer[MethodsKey] as Implementations : undefined
