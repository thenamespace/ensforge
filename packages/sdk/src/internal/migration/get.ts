import * as Effect from "effect/Effect"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Migration from "../../Migration.ts"
import { requireAddress } from "../address.ts"
import { parts as toParts } from "../name/parts.ts"
import { recordInventory } from "../records/inventory.ts"
import * as Reader from "../rpc/reader.ts"
import { discoverSubnames } from "./discover.ts"
import { inspectMigration } from "./inspect.ts"

/** @internal */
export const get = Effect.fn("Migration.get")(function*(
  ens: Ensforge.Ensforge,
  options: Migration.get.Parameters
): Effect.fn.Return<Migration.get.Value, EnsforgeError.EnsforgeError> {
  const context = { operation: "Migration.get", ensName: options.name }
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const account = options.account === undefined
    ? ens.account
    : yield* Effect.fromResult(requireAddress(options.account, "account", context))
  const resolver = options.resolver === undefined || options.resolver === "new" || options.resolver === "owned"
      || options.resolver === "keep"
    ? options.resolver
    : yield* Effect.fromResult(requireAddress(options.resolver, "resolver", context))

  const { status } = yield* inspectMigration(reader, parts, { account, resolver })
  if (status.status === "migrated" || status.status === "not-required") return { ...status, discovered: null }

  // The indexer answers for its latest block, whatever block the inspection read at.
  const copies = status.resolver.plan === "new" || status.resolver.plan === "owned"
    || status.resolver.plan === "public-v2"
  const { inventory, subnames } = yield* Effect.all({
    inventory: copies ? recordInventory(reader, status.name) : Effect.succeed(null),
    subnames: discoverSubnames(reader, status.name)
  }, { concurrency: "unbounded" })
  if (inventory === null && subnames === null) return { ...status, discovered: null }

  return {
    ...status,
    discovered: {
      records: inventory === null
        ? null
        : { keys: inventory.keys, skipped: inventory.skipped, complete: inventory.complete },
      subnames
    }
  }
})
