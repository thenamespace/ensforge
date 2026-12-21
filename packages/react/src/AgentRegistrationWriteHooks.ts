/**
 * Hooks that write ENSIP-25 agent registrations.
 *
 * @stability unstable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import * as AgentRegistration from "@ensforge/sdk/AgentRegistration"
import * as EffectWrite from "@ensforge/sdk/effect/Write"
import type * as Records from "@ensforge/sdk/Records"
import type * as Write from "@ensforge/sdk/Write"

import { useWriteAtom } from "./internal/useWriteAtom.ts"
import type * as WriteAtom from "./internal/writeAtom.ts"
import type { WriteConfig, WriteResult } from "./WriteHooks.ts"

type SendError = Write.send.ErrorType<Write.Write<void, Records.set.ErrorType>>

const addAgent: WriteAtom.Sender<AgentRegistration.add.Options, Write.Write.Result<void>, SendError> = {
  run: (options, sendOptions) => EffectWrite.send(AgentRegistration.add(options), sendOptions),
  sent: (result) => result
}

const removeAgent: WriteAtom.Sender<AgentRegistration.remove.Options, Write.Write.Result<void>, SendError> = {
  run: (options, sendOptions) => EffectWrite.send(AgentRegistration.remove(options), sendOptions),
  sent: (result) => result
}

/**
 * Attests that a name belongs to an agent: sets the agent's ENSIP-25 text record.
 *
 * **Example** (Linking an agent)
 *
 * ```ts
 * import { useAddAgentRegistration } from "@ensforge/react"
 *
 * const { send } = useAddAgentRegistration()
 * send({
 *   name: "agent.eth",
 *   registry: { chainId: 1, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" },
 *   agentId: 167n
 * })
 * ```
 *
 * @see `AgentRegistration.add`
 * @stability unstable
 * @category hooks
 * @since 1.3.0
 */
export const useAddAgentRegistration = (
  config?: WriteConfig | undefined
): WriteResult<AgentRegistration.add.Options, Write.Write.Result<void>, SendError> =>
  useWriteAtom(config?.client, addAgent)

/**
 * Withdraws a name's attestation of an agent: deletes the agent's ENSIP-25 text record.
 *
 * @see `AgentRegistration.remove`
 * @stability unstable
 * @category hooks
 * @since 1.3.0
 */
export const useRemoveAgentRegistration = (
  config?: WriteConfig | undefined
): WriteResult<AgentRegistration.remove.Options, Write.Write.Result<void>, SendError> =>
  useWriteAtom(config?.client, removeAgent)
