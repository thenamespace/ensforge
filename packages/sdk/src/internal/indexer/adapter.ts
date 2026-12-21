import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Indexer from "../../Indexer.ts"
import * as IndexerError from "../../IndexerError.ts"
import type * as IndexerModel from "../../IndexerModel.ts"
import { isEnsforgeError } from "../errors/ensforgeError.ts"
import * as internal from "./indexer.ts"

const defaults = {
  asOf: null,
  snapshots: {},
  asOfToken: null,
  completeness: "full",
  unsupportedReason: null,
  unsupportedFields: [],
  origin: null
} as const satisfies Omit<IndexerModel.Meta, "indexer">

// The reads of one resource, which answer `null` when it does not exist; every other answer is an object.
const nullable: ReadonlyArray<Indexer.Indexer.Method> = [
  "getName",
  "getRecords",
  "getRegistry",
  "getResolver",
  "getNamespace"
]

// Adapter methods are looked up by name, so their query and answer types are erased here and restored by `make`.
type Erased = (query: unknown, context: Indexer.Indexer.Context) => Effect.Effect<unknown, EnsforgeError.EnsforgeError>

/**
 * An adapter's answer, checked and completed: missing metadata gets its defaults, `indexer` is the adapter's id, and
 * a page must carry `items`.
 *
 * @internal
 */
export const complete = (
  id: string,
  method: Indexer.Indexer.Method,
  draft: unknown
): Effect.Effect<unknown, IndexerError.IndexerError> => {
  const invalid = (detail: string) =>
    Effect.fail(
      new IndexerError.IndexerError({
        reason: new IndexerError.IndexerResponseInvalid({ indexer: id, route: method, detail })
      })
    )

  if (draft === null) return nullable.includes(method) ? Effect.succeed(null) : invalid("the answer is null")
  if (!Predicate.isObject(draft) || Arr.isArray(draft)) return invalid("the answer is not an object")
  if ("items" in draft && !Arr.isArray(draft.items)) return invalid("the page has no `items` array")
  if (method === "getStatus") return Effect.succeed({ ...draft, indexer: id })

  return Effect.succeed({ ...defaults, ...draft, indexer: id })
}

const build = (
  adapter: { readonly id: string; readonly key?: string | undefined },
  wrap: (method: Indexer.Indexer.Method, run: Function) => Erased
): Indexer.Indexer => {
  const methods: Record<string, Erased> = {}
  for (const method of internal.methods) {
    const run: unknown = (adapter as Record<string, unknown>)[method]
    if (!Predicate.isFunction(run)) continue

    const wrapped = wrap(method, run)
    methods[method] = (query, context) =>
      Effect.flatMap(wrapped(query, context), (draft) => complete(adapter.id, method, draft))
  }

  return internal.make({ id: adapter.id, key: adapter.key ?? adapter.id, methods })
}

/** @internal */
export const make = (adapter: Indexer.Indexer.Adapter): Indexer.Indexer =>
  build(adapter, (_, run) => (query, context) => run.call(adapter, query, context))

/** @internal */
export const fromPromise = (adapter: Indexer.Indexer.PromiseAdapter): Indexer.Indexer =>
  build(adapter, (method, run) => (query, context) =>
    Effect.tryPromise({
      try: (signal) => run.call(adapter, query, { chainId: context.chainId, signal }),
      // An ensforge error says how the failure counts; anything else is the adapter failing.
      catch: (cause): EnsforgeError.EnsforgeError =>
        isEnsforgeError(cause) ? cause : new IndexerError.IndexerError({
          reason: new IndexerError.IndexerUnavailable({
            indexer: adapter.id,
            route: method,
            detail: "the adapter rejected",
            cause
          })
        })
    }))
