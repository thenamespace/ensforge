import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Indexer from "../../Indexer.ts"
import * as IndexerError from "../../IndexerError.ts"
import type * as IndexerFallback from "../../IndexerFallback.ts"
import * as internal from "./indexer.ts"

const reasons: Readonly<Record<string, IndexerFallback.Reason>> = {
  IndexerUnavailable: "unavailable",
  IndexerRateLimited: "rateLimited",
  IndexerUnsupported: "unsupported",
  IndexerBehind: "behind"
}

// Cursors and snapshot tokens carry the index of the indexer that issued them, so a follow-up read goes back to it:
// the others cannot read them.
const tagPattern = /^f(\d+):(.*)$/su

const tag = (index: number, value: unknown): unknown => Predicate.isString(value) ? `f${index}:${value}` : value

const untag = (value: string | undefined): { readonly index: number; readonly value: string } | undefined => {
  const match = value === undefined ? null : tagPattern.exec(value)

  return match === null ? undefined : { index: Number(match[1]), value: match[2] ?? "" }
}

interface Pinnable {
  readonly cursor?: string | undefined
  readonly at?: { readonly token?: string } | { readonly timestamp?: unknown } | undefined
}

// The indexer a tagged cursor or `at.token` came from, and the query with them untagged.
const pinned = (query: Pinnable) => {
  const cursor = untag(query.cursor)
  const token = query.at !== undefined && "token" in query.at ? untag(query.at.token) : undefined
  const index = cursor?.index ?? token?.index
  if (index === undefined) return undefined

  return {
    index,
    query: {
      ...query,
      ...(cursor === undefined ? {} : { cursor: cursor.value }),
      ...(token === undefined ? {} : { at: { token: token.value } })
    }
  }
}

const tagged = (index: number, answer: unknown): unknown => {
  if (!Predicate.isObject(answer)) return answer

  return {
    ...answer,
    ...("cursor" in answer ? { cursor: tag(index, answer.cursor) } : {}),
    ...("asOfToken" in answer ? { asOfToken: tag(index, answer.asOfToken) } : {})
  }
}

type Erased = (query: unknown, context: Indexer.Indexer.Context) => Effect.Effect<unknown, EnsforgeError.EnsforgeError>

/** @internal */
export const make = (
  indexers: Arr.NonEmptyReadonlyArray<Indexer.Indexer>,
  options: { readonly on?: ReadonlyArray<IndexerFallback.Reason> | undefined } = {}
): Indexer.Indexer => {
  const implementations = Arr.map(indexers, (indexer) => {
    const implementation = internal.implementationsOf(indexer)
    if (implementation === undefined) {
      throw new TypeError(`IndexerFallback.make: ${indexer.id} was not made by ensforge`)
    }

    return implementation as Readonly<Record<string, Erased | undefined>>
  })
  const moveOn: ReadonlyArray<IndexerFallback.Reason> = options.on ??
    ["unavailable", "rateLimited", "unsupported", "behind"]
  const id = `fallback(${Arr.join(Arr.map(indexers, (indexer) => indexer.id), ", ")})`

  const methods: Record<string, Erased> = {}
  for (const method of internal.methods) {
    if (Arr.every(implementations, (implementation) => implementation[method] === undefined)) continue

    const ask = (index: number, query: unknown, context: Indexer.Indexer.Context) => {
      const run = implementations[index]?.[method]

      return run === undefined ? undefined : Effect.map(run(query, context), (answer) => tagged(index, answer))
    }

    methods[method] = Effect.fnUntraced(function*(query: unknown, context: Indexer.Indexer.Context) {
      const pin = Predicate.isObject(query) ? pinned(query) : undefined
      if (pin !== undefined) {
        // Another indexer cannot read a tagged cursor or token, so a pinned read never falls through.
        const answer = ask(pin.index, pin.query, context)
        if (answer !== undefined) return yield* answer

        return yield* new IndexerError.IndexerError({
          reason: new IndexerError.IndexerUnsupported({
            indexer: id,
            detail: `the cursor or snapshot token comes from indexer ${pin.index}, which does not serve ${method}`
          })
        })
      }

      let failure: EnsforgeError.EnsforgeError | undefined
      for (let index = 0; index < implementations.length; index++) {
        const answer = ask(index, query, context)
        if (answer === undefined) continue

        const outcome = yield* answer.pipe(
          Effect.map((value) => ({ ok: true as const, value })),
          Effect.catch((error: EnsforgeError.EnsforgeError) => {
            const reason = error._tag === "IndexerError" ? reasons[error.reason._tag] : undefined

            return reason !== undefined && moveOn.includes(reason)
              ? Effect.succeed({ ok: false as const, error })
              : Effect.fail(error)
          })
        )
        if (outcome.ok) return outcome.value
        // An indexer that does not serve the query explains less than one that failed.
        if (failure === undefined || outcome.error.code !== "INDEXER_UNSUPPORTED") failure = outcome.error
      }

      return yield* Effect.fail(
        failure ?? new IndexerError.IndexerError({
          reason: new IndexerError.IndexerUnsupported({ indexer: id, detail: `no indexer serves ${method}` })
        })
      )
    })
  }

  return internal.make({
    id,
    key: `fallback(${Arr.join(Arr.map(indexers, (indexer) => indexer.key), ", ")})`,
    methods
  })
}
