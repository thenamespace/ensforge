import { Migration } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import { anyCode, describe, either, Index, nearBoundary, type Run, send, SequenceFailure } from "../model/command.ts"
import { pick, sameAddress, withV1 } from "../model/model.ts"
import { resyncV2 } from "../model/sync.ts"
import { actorOf } from "./names.ts"

/**
 * Migrates an ENSv1 name to ENSv2, keeping its resolver.
 *
 * @internal
 */
export const Migrate = Schema.Struct({ kind: Schema.Literal("migrate"), name: Index, actor: Index })

// Whether a migration may go ahead is `Migration.get`'s call: the migration invariant checks that it predicts the
// simulation. Here any of these refusals is accepted.
const refusals = [
  "NOT_ELIGIBLE",
  "ALREADY_MIGRATED",
  "RECORDS_UNKNOWN",
  "NOT_OWNER",
  "NOT_APPROVED",
  "FUSE_BURNED",
  "NAME_EXPIRED",
  "NAME_NOT_REGISTERED",
  "UNSUPPORTED_PROTOCOL"
]

/**
 * @internal
 */
export const migrate = Effect.fnUntraced(function*(run: Run, command: typeof Migrate.Type) {
  const { model, world } = run
  const name = pick(world.v1Names, command.name)
  const actor = actorOf(world, command.actor)
  const entry = model.v1[name]
  if (entry === undefined) return model

  const owner = entry.wrapped ? entry.manager : entry.registrant
  const label = name.slice(0, name.indexOf("."))
  const options = { names: name, resolver: "keep" } as const

  const outcome = yield* send({
    ...run,
    actor: actor.name,
    label: describe("Migration.migrate", options),
    write: Migration.migrate(options),
    // Near an expiry the name may lapse between the check and the next block's simulation.
    expected: nearBoundary(model, world) ? either(anyCode) : either(...refusals)
  })
  if (!outcome.ok) return model

  // The migrated name keeps its owner and its resolver, with the records in it, and its ENSv1 children stay.
  const migrated = yield* resyncV2(world, withV1(model, name, { ...entry, migrated: true }), label, {
    ownResolver: entry.ownResolver,
    url: entry.url,
    addr: entry.addr,
    sub: entry.sub
  })
  const v2 = migrated.v2[label]
  if (v2 === undefined || !sameAddress(v2.owner, owner)) {
    return yield* new SequenceFailure({
      message: `${name} migrated to ENSv2 owned by ${v2?.owner ?? "nobody"}, not its ENSv1 owner ${owner}`
    })
  }

  return migrated
})
