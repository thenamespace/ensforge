import * as Effect from "effect/Effect"
import * as Result from "effect/Result"

import type * as AgentRegistration from "../../AgentRegistration.ts"
import * as InputError from "../../InputError.ts"
import * as Records from "../../Records.ts"
import type * as Write from "../../Write.ts"
import { definitionOf, make } from "../write/write.ts"
import { toKey } from "./key.ts"

/**
 * A `Records.set` of the agent's ENSIP-25 key under the write's own operation: `value` sets it, `null` deletes it.
 * A key that cannot be built fails the plan, so making the write never throws.
 *
 * @internal
 */
export const agentRecord = (
  operation: "AgentRegistration.add" | "AgentRegistration.remove",
  options: AgentRegistration.remove.Options,
  value: string | null
): Write.Write<void, Records.set.ErrorType> => {
  const context = { operation, ensName: options.name }
  const key = value === ""
    ? Result.fail(
      new InputError.InputError({
        reason: new InputError.InvalidRecordValue({
          input: value,
          record: "an agent registration",
          detail: "ENSIP-25 attests with a value that is not empty"
        }),
        ...context
      })
    )
    : toKey(options, context)
  if (Result.isFailure(key)) {
    return make({ operation, options, plan: () => Effect.fail(key.failure), value: () => undefined })
  }

  const definition = definitionOf(Records.set({ name: options.name, texts: { [key.success]: value } }))

  return make({ ...definition, operation, options }) as Write.Write<void, Records.set.ErrorType>
}
