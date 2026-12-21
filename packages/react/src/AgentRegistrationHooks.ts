/**
 * Hooks that read ENSIP-25 agent registrations.
 *
 * @stability unstable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import type * as PromiseAgentRegistration from "@ensforge/sdk/AgentRegistration"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"

import * as AgentRegistrationReads from "./AgentRegistrationReads.ts"
import { type ReadConfig, type ReadResult, useRead } from "./ReadHooks.ts"

/**
 * Reads whether a name attests an agent, as ENSIP-25's verification does: `true` when the agent's text record is not
 * empty.
 *
 * **Example** (A verified badge)
 *
 * ```ts
 * import { useAgentVerification } from "@ensforge/react"
 *
 * const { data: verified } = useAgentVerification({
 *   name: "agent.eth",
 *   registry: { chainId: 1, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" },
 *   agentId: 167n
 * })
 * ```
 *
 * @see `AgentRegistration.verify`
 * @stability unstable
 * @category hooks
 * @since 1.3.0
 */
export const useAgentVerification = (
  options: PromiseAgentRegistration.verify.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<boolean, EnsforgeError.EnsforgeError> => useRead(AgentRegistrationReads.verify, options, config)

/**
 * Reads the agent registrations a name holds. It needs an indexer.
 *
 * @see `AgentRegistration.get`
 * @stability unstable
 * @category hooks
 * @since 1.3.0
 */
export const useAgentRegistrations = (
  options: PromiseAgentRegistration.get.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<ReadonlyArray<PromiseAgentRegistration.AgentRegistration>, EnsforgeError.EnsforgeError> =>
  useRead(AgentRegistrationReads.get, options, config)
