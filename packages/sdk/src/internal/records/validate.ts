import * as Effect from "effect/Effect"

import type * as InputError from "../../InputError.ts"
import type * as Records from "../../Records.ts"

/**
 * Checks record values as `Records.set` does before it reads the chain. The checks load with the first call, as the
 * planner does.
 *
 * @internal
 */
export const validate = (changes: Records.Changes): Effect.Effect<Records.Changes, InputError.InputError> =>
  Effect.flatMap(
    Effect.promise(() => import("./write/calls.ts")),
    ({ encodeChanges }) => Effect.as(encodeChanges(changes, { operation: "Records.validate" }), changes)
  )
