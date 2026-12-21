import * as Effect from "effect/Effect"
import * as Schedule from "effect/Schedule"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Indexer from "../../Indexer.ts"
import * as IndexerError from "../../IndexerError.ts"
import type * as IndexerModel from "../../IndexerModel.ts"
import { callIndexer } from "./call.ts"

/**
 * Polls `getStatus` every 2 seconds until the indexer reports `blockNumber` on the chain, for at most `timeout`.
 *
 * @internal
 */
export const waitForBlock = Effect.fn("Indexer.waitForBlock")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.waitForBlock.Parameters
): Effect.fn.Return<IndexerModel.ChainStatus, EnsforgeError.EnsforgeError> {
  const chainId = options.chainId ?? ens.chain.id
  const context = { operation: "Indexer.waitForBlock", chainId }
  const indexer = ens.config.indexer?.id
  const timeout = options.timeout ?? 60_000
  const fail = (reason: IndexerError.Reason) => Effect.fail(new IndexerError.IndexerError({ reason, ...context }))

  // Suspended, so each retry asks the adapter again: an adapter may build its answer when called.
  const poll = Effect.flatMap(Effect.suspend(() => callIndexer(ens, "getStatus", {}, context)), (status) => {
    const chain = status.chains[chainId]
    if (chain === undefined) {
      return fail(
        new IndexerError.IndexerUnsupported({ indexer, detail: `its status does not report chain ${chainId}` })
      )
    }

    return chain.indexed !== null && chain.indexed >= options.blockNumber
      ? Effect.succeed(chain)
      : fail(new IndexerError.IndexerBehind({ indexer, detail: `block ${chain.indexed ?? "none"} is indexed` }))
  })

  return yield* poll.pipe(
    // A lagging indexer, or one failing for now, is worth asking again; one that cannot serve the status is not.
    Effect.retry({ schedule: Schedule.spaced("2 seconds"), while: (error) => error.isRetryable }),
    Effect.timeoutOrElse({
      duration: timeout,
      orElse: () =>
        fail(
          new IndexerError.IndexerBehind({
            indexer,
            detail: `block ${options.blockNumber} was not indexed within ${timeout} ms`
          })
        )
    })
  )
})
