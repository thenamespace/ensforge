/**
 * ENSIP-25 agent registrations: text records by which a name attests that it belongs to an AI agent in an agent
 * registry, such as ERC-8004's.
 *
 * @stability unstable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import type * as Option from "effect/Option"
import type * as Result from "effect/Result"

import * as Root from "../AgentRegistration.ts"
import type * as EnsforgeError from "../EnsforgeError.ts"
import type * as InputError from "../InputError.ts"
import * as reads from "../internal/agentRegistration/reads.ts"
import type * as Records from "../Records.ts"
import type * as Write from "../Write.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * An agent registry contract on an EVM chain.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export type Registry = Root.Registry

/**
 * An agent: its registry and its id there.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export type Agent = Root.Agent

/**
 * An agent as the functions of this module take it.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export type AgentInput = Root.AgentInput

/**
 * A registration a name holds.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export type AgentRegistration = Root.AgentRegistration

/**
 * The ENSIP-25 text record key of an agent; see `AgentRegistration.toKey` in the Promise API.
 *
 * @stability unstable
 * @category encoding
 * @since 1.3.0
 */
export const toKey: (agent: AgentInput) => Result.Result<string, InputError.InputError> = Root.toKey

/**
 * The ENSIP-25 text record key of an agent, throwing when it cannot be built.
 *
 * @stability unstable
 * @category encoding
 * @since 1.3.0
 */
export const toKeyUnsafe: (agent: AgentInput) => string = Root.toKeyUnsafe

/**
 * The agent an ENSIP-25 text record key names, or `None` for any other key.
 *
 * @stability unstable
 * @category decoding
 * @since 1.3.0
 */
export const fromKey: (key: string) => Option.Option<Agent> = Root.fromKey

/**
 * Checks whether a name attests an agent; see `AgentRegistration.verify` in the Promise API.
 *
 * @stability unstable
 * @category reading
 * @since 1.3.0
 */
export const verify = (
  options: Root.verify.Parameters
): Effect.Effect<boolean, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.verify(ens, options))

/**
 * Lists the agent registrations a name holds; see `AgentRegistration.get` in the Promise API.
 *
 * @stability unstable
 * @category reading
 * @since 1.3.0
 */
export const get = (
  options: Root.get.Parameters
): Effect.Effect<ReadonlyArray<AgentRegistration>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.get(ens, options))

/**
 * Attests that a name belongs to an agent; see `AgentRegistration.add` in the Promise API.
 *
 * @stability unstable
 * @category writing
 * @since 1.3.0
 */
export const add: (options: Root.add.Options) => Write.Write<void, Records.set.ErrorType> = Root.add

/**
 * Withdraws a name's attestation of an agent; see `AgentRegistration.remove` in the Promise API.
 *
 * @stability unstable
 * @category writing
 * @since 1.3.0
 */
export const remove: (options: Root.remove.Options) => Write.Write<void, Records.set.ErrorType> = Root.remove
