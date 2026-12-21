/**
 * The reads of ENSIP-25 agent registrations (the sdk's `AgentRegistration` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability unstable
 * @since 1.3.0
 */
import type * as PromiseAgentRegistration from "@ensforge/sdk/AgentRegistration"
import * as AgentRegistration from "@ensforge/sdk/effect/AgentRegistration"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"

import * as Read from "./Read.ts"

/**
 * Reads whether a name attests an agent.
 *
 * **Details**
 *
 * The `Read` of `AgentRegistration.verify` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"AgentRegistration.verify"`.
 *
 * @stability unstable
 * @category constants
 * @since 1.3.0
 */
export const verify: Read.Read<PromiseAgentRegistration.verify.Parameters, boolean, EnsforgeError.EnsforgeError> = Read
  .make({ key: "AgentRegistration.verify", run: AgentRegistration.verify })

/**
 * Reads the agent registrations a name holds.
 *
 * **Details**
 *
 * - The `Read` of `AgentRegistration.get` in `@ensforge/sdk/effect`, keyed by its span name,
 *   `"AgentRegistration.get"`.
 * - The indexer lists the keys, so a write refreshes it once the indexer reaches the write's block.
 *
 * @stability unstable
 * @category constants
 * @since 1.3.0
 */
export const get: Read.Read<
  PromiseAgentRegistration.get.Parameters,
  ReadonlyArray<AgentRegistration.AgentRegistration>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "AgentRegistration.get", run: AgentRegistration.get })
