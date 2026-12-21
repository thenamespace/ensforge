import * as Option from "effect/Option"
import * as Result from "effect/Result"

import type * as AgentRegistration from "../../AgentRegistration.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as InteropAddress from "../interopAddress/interopAddress.ts"

// ENSIP-25: `agent-registration[<ERC-7930 registry>][<agent id>]`, the agent id free of brackets.
const keyPattern = /^agent-registration\[(0x[0-9a-fA-F]+)\]\[([^[\]]+)\]$/u
const bracket = /[[\]]/u

/** @internal */
export const toKey = (
  agent: AgentRegistration.AgentInput,
  context: EnsforgeError.Context = {}
): Result.Result<string, InputError.InputError> => {
  const agentId = String(agent.agentId)
  if (agentId === "" || bracket.test(agentId)) {
    return Result.fail(
      new InputError.InputError({
        reason: new InputError.InvalidArgument({
          argument: "agentId",
          input: agent.agentId,
          detail: "an agent id is not empty and has no `[` or `]` (ENSIP-25)"
        }),
        ...context
      })
    )
  }

  return InteropAddress.encode({ chainId: agent.registry.chainId, address: agent.registry.address }).pipe(
    Result.mapError((error) => new InputError.InputError({ reason: error.reason, ...context })),
    Result.map((registry) => `agent-registration[${registry}][${agentId}]`)
  )
}

/** @internal */
export const fromKey = (key: string): Option.Option<AgentRegistration.Agent> => {
  const match = keyPattern.exec(key)
  if (match === null) return Option.none()

  const [, registry = "", agentId = ""] = match

  return Result.getSuccess(InteropAddress.decode(registry)).pipe(
    Option.flatMap((decoded) =>
      decoded._tag === "Evm" && decoded.chainId !== null && decoded.address !== null
        ? Option.some({ registry: { chainId: decoded.chainId, address: decoded.address }, agentId })
        : Option.none()
    )
  )
}
