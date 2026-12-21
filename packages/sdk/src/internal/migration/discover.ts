import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as MigrationError from "../../MigrationError.ts"
import { callIndexer } from "../indexer/call.ts"
import { partsOf } from "../name/parts.ts"
import { wrappedLabel } from "../name/wrappedLabel.ts"
import type { Reader } from "../rpc/reader.ts"

// Recreating more subnames than this in one migration is better done with an explicit list.
const maxDiscovered = 500

const notFound = (error: EnsforgeError.EnsforgeError) =>
  error._tag === "IndexerError" && error.reason._tag === "IndexerNotFound"

/**
 * M22: the live subnames of `name` at every depth, from the client's indexer, parents before their children. A label
 * the indexer knows only by its hash keeps its `[hash]` form unless the NameWrapper recorded it, so the planner can
 * leave it behind with a reason (M15). Only children the indexer counts subnames for, or does not count, are searched
 * further. `null` without an indexer, or when the indexer does not know the name.
 *
 * @internal
 */
export const discoverSubnames = Effect.fnUntraced(function*(
  reader: Reader,
  name: string
): Effect.fn.Return<ReadonlyArray<string> | null, EnsforgeError.EnsforgeError> {
  if (reader.ens.config.indexer === undefined) return null

  const found: Array<string> = []
  const parents = [name]
  for (let parent = parents.shift(); parent !== undefined; parent = parents.shift()) {
    let cursor: string | undefined
    do {
      const page = yield* callIndexer(reader.ens, "getSubnames", {
        name: parent,
        namespace: "ens",
        includeExpired: false,
        limit: 200,
        cursor
      }, reader.context).pipe(Effect.catchIf(notFound, () => Effect.succeed(null)))
      // Only the migrating name itself decides whether the indexer knows the tree.
      if (page === null && parent === name) return null
      if (page === null) break

      // Lists can include children that no longer exist (unregistered in the ENSv1 registry).
      const live = Arr.filter(page.items, (child) => child.status === "active" || child.status === null)
      const named = yield* Effect.forEach(
        live,
        (child) =>
          Effect.map(wrappedLabel(reader, partsOf(child.name)), (label) => ({
            child,
            name: label === undefined ? child.name : [label, ...child.name.split(".").slice(1)].join(".")
          })),
        { concurrency: "unbounded" }
      )
      for (const { child, name: full } of named) {
        found.push(full)
        // A child known only by its hash cannot be searched by name.
        if (child.subnameCount !== 0 && !partsOf(full).encodedLabel) parents.push(full)
      }
      if (found.length > maxDiscovered) {
        return yield* new MigrationError.MigrationError({
          reason: new MigrationError.NotEligible({
            name,
            blockers: ["subnames-left-behind"],
            detail: `the indexer lists more than ${maxDiscovered} subnames; pass the ones to recreate in \`subnames\``
          }),
          ...reader.context,
          ensName: name
        })
      }

      cursor = page.hasMore ? (page.cursor ?? undefined) : undefined
    } while (cursor !== undefined)
  }

  return found
})
