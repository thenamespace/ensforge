import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import { callIndexer } from "../indexer/call.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * M17: refuses removing an ENSv1 name that still has subnames, which would keep their registry rows and resolvers and
 * resolve under a parent nobody holds. Expired children count: their rows stay too. Only an indexer knows a name's
 * children, so without one the plan warns `SUBNAMES_UNCHECKED` instead. An indexer can lag the chain: best effort.
 *
 * @internal
 */
export const requireNoSubnames = Effect.fnUntraced(function*(
  reader: Reader,
  name: string,
  allowOrphanedSubnames: boolean
): Effect.fn.Return<ReadonlyArray<Plan.Warning>, EnsforgeError.EnsforgeError> {
  if (allowOrphanedSubnames) return []
  if (reader.ens.config.indexer === undefined) {
    return [{
      code: "SUBNAMES_UNCHECKED",
      message:
        `No indexer is configured, so ${name} was not checked for subnames; any it has keep resolving without it.`
    }]
  }

  const page = yield* callIndexer(reader.ens, "getSubnames", {
    name,
    namespace: "ens",
    includeExpired: true,
    limit: 200
  }, reader.context).pipe(
    Effect.catchIf(
      (error) => error._tag === "IndexerError" && error.reason._tag === "IndexerNotFound",
      () => Effect.succeed({ items: [], hasMore: false })
    )
  )
  const live = Arr.filter(page.items, (row) => row.status !== "released" && row.status !== "unregistered")
  if (live.length === 0 && !page.hasMore) return []

  return yield* new NameError.NameError({
    reason: new NameError.NameHasSubnames({
      detail: live.length === 0
        ? "the indexer lists more subnames"
        : `the indexer lists ${live.length === 200 ? "200 or more" : live.length}`
    }),
    ...reader.context
  })
})
