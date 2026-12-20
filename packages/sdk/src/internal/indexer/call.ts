import * as Effect from "effect/Effect"

import * as ConfigError from "../../ConfigError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Indexer from "../../Indexer.ts"
import * as IndexerError from "../../IndexerError.ts"
import { type Implementation, implementationsOf } from "./indexer.ts"

/**
 * Asks the client's indexer one query. Its `IndexerError`s carry the read's context (`operation`, `ensName`).
 *
 * @internal
 */
export const callIndexer = <M extends Indexer.Indexer.Method>(
  ens: Ensforge.Ensforge,
  method: M,
  query: Indexer.Indexer.Queries[M],
  context: EnsforgeError.Context
): Effect.Effect<Indexer.Indexer.Answers[M], EnsforgeError.EnsforgeError> => {
  const indexer = ens.config.indexer
  if (indexer === undefined) {
    return Effect.fail(new ConfigError.ConfigError({ reason: new ConfigError.IndexerNotConfigured({}), ...context }))
  }

  const run = implementationsOf(indexer)?.[method] as Implementation<M> | undefined
  if (run === undefined) {
    return Effect.fail(
      new IndexerError.IndexerError({
        reason: new IndexerError.IndexerUnsupported({ indexer: indexer.id, detail: `it does not serve ${method}` }),
        ...context
      })
    )
  }

  return run(query, { chainId: ens.chain.id }).pipe(
    Effect.mapError((error) =>
      error._tag === "IndexerError" && error.operation === undefined
        ? new IndexerError.IndexerError({
          reason: error.reason,
          ...context,
          ensName: error.ensName ?? context.ensName,
          chainId: error.chainId
        })
        : error
    )
  )
}

/**
 * `null` as is, or `IndexerError` (`IndexerNotFound`) with `strict`.
 *
 * @internal
 */
export const orNotFound = <A>(
  answer: A | null,
  options: { readonly strict?: boolean | undefined; readonly resource: string; readonly indexer: string | undefined },
  context: EnsforgeError.Context
): Effect.Effect<A | null, IndexerError.IndexerError> =>
  answer === null && options.strict === true
    ? Effect.fail(
      new IndexerError.IndexerError({
        reason: new IndexerError.IndexerNotFound({ indexer: options.indexer, resource: options.resource }),
        ...context
      })
    )
    : Effect.succeed(answer)
