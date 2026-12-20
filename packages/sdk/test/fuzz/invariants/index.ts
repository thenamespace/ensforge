import { EnsforgeError } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"

import type { Command } from "../commands/index.ts"
import { nearBoundary, SequenceFailure } from "../model/command.ts"
import type { Model } from "../model/model.ts"
import type { World } from "../model/world.ts"
import { migrationPredicts } from "./migration.ts"
import { permissionOracle } from "./oracle.ts"
import { sampler } from "./sample.ts"
import { readsMatchModel } from "./state.ts"

/**
 * Every invariant, checked after each command; the sampled ones vary with the step.
 *
 * @internal
 */
export const invariants = Effect.fnUntraced(
  function*(world: World, model: Model, step: number, command: Command) {
    const choose = sampler(step, command)

    yield* readsMatchModel(world, model).pipe(Effect.provideContext(world.reader))
    // Predictions about the next block are only compared away from time boundaries.
    if (nearBoundary(model, world)) return

    yield* permissionOracle(world, choose)
    yield* migrationPredicts(world, choose)
  },
  // A read that fails is a finding like a mismatch: it is shrunk and reported.
  Effect.catchIf(
    EnsforgeError.isEnsforgeError,
    (error) => Effect.fail(new SequenceFailure({ message: `a read failed: ${error.code}: ${error.shortMessage}` }))
  )
)
