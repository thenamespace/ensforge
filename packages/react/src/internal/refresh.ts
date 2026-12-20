import * as EnsforgeService from "@ensforge/sdk/effect/Ensforge"
import * as Indexer from "@ensforge/sdk/effect/Indexer"
import type * as Ensforge from "@ensforge/sdk/Ensforge"
import * as Name from "@ensforge/sdk/Name"
import type * as Plan from "@ensforge/sdk/Plan"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import type { TransactionReceipt } from "viem"
import { getBlockNumber } from "viem/actions"

import { invalidate } from "./subjects.ts"

/**
 * Refreshes the reads a sent plan changed: chain reads at once, and indexer reads once the indexer reports the block
 * the plan's last transaction landed in.
 *
 * **Details**
 *
 * - What changed is the plan's: the names it `touches` and their parents (subname lists), the addresses it touches,
 *   and its signer (primary names, "my names" lists).
 * - `Write.send` waits for the receipts, so chain reads are fresh when it returns. Indexers lag the chain: their
 *   reads refresh once `Indexer.getStatus` reports the block on the plan's chain (an L2 for names that live there),
 *   polled every 2 seconds for a minute; an indexer without a status is given 5 seconds instead.
 * - Without receipts (a send that failed after a confirmed step), the block is the plan chain's latest.
 *
 * @internal
 */
export const refreshAfterWrite = (
  registry: AtomRegistry.AtomRegistry,
  client: Ensforge.Ensforge,
  plan: Plan.Plan,
  receipts: ReadonlyArray<TransactionReceipt>
): Effect.Effect<void> => {
  const touched = plan.touches?.names ?? []
  const parents = Arr.flatMap(touched, (name) =>
    Result.match(Name.parse(name), {
      onFailure: () => [],
      onSuccess: ({ parent }) => parent === null ? [] : [parent]
    }))
  const subjects = {
    names: [...touched, ...parents],
    addresses: [...plan.touches?.addresses ?? [], ...plan.account === undefined ? [] : [plan.account]],
    // Reads are keyed by the client's ENS chain, even of names that live on an L2.
    chainId: client.chain.id
  }

  const refreshIndexer = Effect.gen(function*() {
    const block = receipts.at(-1)?.blockNumber ?? (yield* Effect.flatMap(
      EnsforgeService.viemClient({ chainId: plan.chainId }),
      (viem) => Effect.tryPromise(() => getBlockNumber(viem, { cacheTime: 0 }))
    ))

    yield* Indexer.getStatus().pipe(
      Effect.flatMap((status) => {
        const indexed = status.chains[plan.chainId]?.indexed

        return indexed != null && indexed >= block ? Effect.void : Effect.fail("behind" as const)
      }),
      // Only a lagging indexer, or one failing for now, is worth asking again; one without a status is not.
      Effect.retry({
        schedule: Schedule.spaced("2 seconds"),
        times: 30,
        while: (error) => error === "behind" || error.isRetryable
      }),
      Effect.catch(() => Effect.sleep("5 seconds"))
    )
    invalidate(registry, client, { ...subjects, indexer: true })
  }).pipe(
    // A refresh is best effort: a chain or indexer that cannot be reached leaves indexer reads to their freshness.
    Effect.ignore,
    Effect.provideService(EnsforgeService.Ensforge, client)
  )

  return Effect.andThen(
    Effect.sync(() => invalidate(registry, client, { ...subjects, indexer: false })),
    client.config.indexer === undefined ? Effect.void : refreshIndexer
  )
}
