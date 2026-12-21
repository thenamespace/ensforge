import { Migration } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"

import { SequenceFailure } from "../model/command.ts"
import { actorNames, type World } from "../model/world.ts"
import { simulates } from "./oracle.ts"
import type { Sampler } from "./sample.ts"

/**
 * For a sampled ENSv1 name and account, `Migration.get` predicts whether migrating simulates.
 *
 * @internal
 */
export const migrationPredicts = Effect.fnUntraced(function*(world: World, choose: Sampler) {
  const name = choose(world.v1Names)
  const actor = choose(actorNames)
  const account = world.actors[actor].address

  const status = yield* Migration.get({ name, account }).pipe(Effect.provideContext(world.reader))
  const simulated = yield* simulates(world, Migration.migrate({ names: name, resolver: "keep" }), account, null)
  if ((status.status === "eligible") === simulated.ok) return

  return yield* new SequenceFailure({
    message: `Migration.get(${name}, ${actor}) is ${status.status} (${status.blockers.join(", ")}), but migrating ${
      simulated.ok ? "simulates" : `fails: ${simulated.detail}`
    }`
  })
})
