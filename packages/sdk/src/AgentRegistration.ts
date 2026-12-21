/**
 * ENSIP-25 agent registrations: text records by which a name attests that it belongs to an AI agent in an agent
 * registry, such as ERC-8004's.
 *
 * **Details**
 *
 * - A registration is the text record `agent-registration[<registry>][<agentId>]`, its registry an ERC-7930
 *   interoperable address (`InteropAddress`). Any non-empty value attests it; ensforge writes `"1"`, as ENSIP-25
 *   recommends.
 * - `verify` checks one registration on chain, as ENSIP-25's verification flow does. `get` lists a name's
 *   registrations, and needs an indexer to know its record keys.
 * - Only registries on EVM chains are read: ENSIP-25 defines the key for them.
 *
 * @stability unstable
 * @since 1.3.0
 */
import type * as Option from "effect/Option"
import * as Result from "effect/Result"
import type { Address } from "viem"

import type * as Ensforge from "./Ensforge.ts"
import type * as InputError from "./InputError.ts"
import * as keys from "./internal/agentRegistration/key.ts"
import * as reads from "./internal/agentRegistration/reads.ts"
import { agentRecord } from "./internal/agentRegistration/write.ts"
import { run } from "./internal/run.ts"
import type * as Records from "./Records.ts"
import type * as Write from "./Write.ts"

/**
 * An agent registry contract on an EVM chain.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface Registry {
  readonly chainId: number
  readonly address: Address
}

/**
 * An agent: its registry and its id there.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface Agent {
  readonly registry: Registry
  /** The registry's id for the agent, such as an ERC-8004 token id in decimal. */
  readonly agentId: string
}

/**
 * An agent as the functions of this module take it: the registry's address as a string (lowercase, or checksummed when
 * mixed-case), and the agent id as a string or a bigint.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface AgentInput {
  readonly registry: { readonly chainId: number; readonly address: string }
  readonly agentId: string | bigint
}

/**
 * A registration a name holds.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface AgentRegistration extends Agent {
  /** The text record key, as the name stores it. */
  readonly key: string
  /** The record's value: never empty, and without meaning beyond that. */
  readonly value: string
}

/**
 * Aborts a Promise read: it rejects with `signal.reason` and stops its requests.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface SignalOption {
  readonly signal?: AbortSignal | undefined
}

/**
 * The ENSIP-25 text record key of an agent.
 *
 * **Details**
 *
 * - The registry is written as lowercase ERC-7930 hex, as ENSIP-25's example is. A key is case-sensitive, so a name
 *   attests with exactly this key.
 * - Fails with `InputError`: `InvalidArgument` for an empty agent id or one with `[` or `]`, and
 *   `InvalidInteropAddress` for a registry whose chain id or address cannot be encoded.
 *
 * **Example** (The ENSIP-25 example)
 *
 * ```ts import.meta.vitest
 * import { AgentRegistration } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * const key = AgentRegistration.toKey({
 *   registry: { chainId: 1, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" },
 *   agentId: 167n
 * })
 *
 * Result.getOrThrow(key) // => "agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]"
 * ```
 *
 * @see toKeyUnsafe
 * @stability unstable
 * @category encoding
 * @since 1.3.0
 */
export const toKey = (agent: AgentInput): Result.Result<string, InputError.InputError> => keys.toKey(agent)

/**
 * The ENSIP-25 text record key of an agent, throwing when it cannot be built.
 *
 * **Gotchas**
 *
 * - Throws `InputError` for the input `AgentRegistration.toKey` fails on.
 *
 * **Example** (A key for `Records.getText`)
 *
 * ```ts import.meta.vitest
 * import { AgentRegistration } from "@ensforge/sdk"
 *
 * const key = AgentRegistration.toKeyUnsafe({
 *   registry: { chainId: 8453, address: "0x1234567890abcdef1234567890abcdef12345678" },
 *   agentId: "42"
 * })
 *
 * key // => "agent-registration[0x00010000022105141234567890abcdef1234567890abcdef12345678][42]"
 * ```
 *
 * @see toKey
 * @stability unstable
 * @category encoding
 * @since 1.3.0
 */
export const toKeyUnsafe = (agent: AgentInput): string => Result.getOrThrow(toKey(agent))

/**
 * The agent an ENSIP-25 text record key names, or `None` for any other key.
 *
 * **Details**
 *
 * `None` too for a key that names a registry ensforge cannot read: one that is not an EVM interoperable address with
 * both a chain id and an address.
 *
 * **Example** (Picking agent keys out of a name's text keys)
 *
 * ```ts import.meta.vitest
 * import { AgentRegistration } from "@ensforge/sdk"
 * import { Option } from "effect"
 *
 * const agent = AgentRegistration.fromKey(
 *   "agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]"
 * )
 *
 * Option.getOrThrow(agent).registry.address // => "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"
 * Option.getOrThrow(agent).agentId // => "167"
 * Option.isNone(AgentRegistration.fromKey("com.twitter")) // => true
 * ```
 *
 * @stability unstable
 * @category decoding
 * @since 1.3.0
 */
export const fromKey = (key: string): Option.Option<Agent> => keys.fromKey(key)

/**
 * Types of `AgentRegistration.verify`.
 *
 * @stability unstable
 * @since 1.3.0
 */
export declare namespace verify {
  /**
   * What `AgentRegistration.verify` reads.
   *
   * @stability unstable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.ReadOptions & AgentInput & { readonly name: string }
}

/**
 * Checks whether a name attests an agent: ENSIP-25's verification, from a registry entry that claims the name.
 *
 * **Details**
 *
 * - It reads the agent's text record on the name, through the Universal Resolver (wildcards and CCIP-Read included),
 *   and answers `true` when the record is not empty.
 * - Fails with `InputError` for the agent `AgentRegistration.toKey` fails on, and for an invalid name.
 *
 * **Gotchas**
 *
 * - An attestation stays when the name changes owner. ENSIP-25 asks clients to weigh ownership changes themselves.
 *
 * **Example** (Verifying an ERC-8004 agent's name)
 *
 * ```ts
 * import { AgentRegistration, Ensforge } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const verified = await AgentRegistration.verify(ens, {
 *   name: "agent.eth",
 *   registry: { chainId: 1, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" },
 *   agentId: 167n
 * })
 * ```
 *
 * @stability unstable
 * @category reading
 * @since 1.3.0
 */
export const verify = (ens: Ensforge.Ensforge, options: verify.Parameters & SignalOption): Promise<boolean> =>
  run(reads.verify(ens, options), options)

/**
 * Types of `AgentRegistration.get`.
 *
 * @stability unstable
 * @since 1.3.0
 */
export declare namespace get {
  /**
   * What `AgentRegistration.get` reads.
   *
   * @stability unstable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.ReadOptions & { readonly name: string }
}

/**
 * Lists the agent registrations a name holds.
 *
 * **Details**
 *
 * - The indexer lists the name's text keys, and the values are read on chain: a registration is listed when its key
 *   names an EVM registry and its value is not empty.
 * - Answers `[]` when the indexer does not know the name.
 * - Fails with `ConfigError` (`IndexerNotConfigured`) without an indexer, and with `InputError` (`InvalidName`) for an
 *   invalid name.
 *
 * **Gotchas**
 *
 * - A name whose records live off-chain lists only the keys the indexer saw: an indexer cannot see a gateway's keys.
 *   Check a known agent with `AgentRegistration.verify`.
 *
 * **Example** (A profile's agents)
 *
 * ```ts
 * import { AgentRegistration, Ensforge, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const registrations = await AgentRegistration.get(ens, { name: "agent.eth" })
 * ```
 *
 * @stability unstable
 * @category reading
 * @since 1.3.0
 */
export const get = (
  ens: Ensforge.Ensforge,
  options: get.Parameters & SignalOption
): Promise<ReadonlyArray<AgentRegistration>> => run(reads.get(ens, options), options)

/**
 * Types of `AgentRegistration.add`.
 *
 * @stability unstable
 * @since 1.3.0
 */
export declare namespace add {
  /**
   * Options for `AgentRegistration.add`.
   *
   * @stability unstable
   * @category models
   * @since 1.3.0
   */
  export interface Options extends AgentInput {
    readonly name: string
    /**
     * The record's value. ENSIP-25 gives it no meaning beyond not being empty.
     *
     * @default "1"
     */
    readonly value?: string | undefined
  }
}

/**
 * Attests that a name belongs to an agent: sets the agent's ENSIP-25 text record on the name.
 *
 * **Details**
 *
 * - It is `Records.set` with one text record, and checks and fails as it does.
 * - Fails with `InputError` when it is prepared, for the agent `AgentRegistration.toKey` fails on or an empty
 *   `value`.
 *
 * **Example** (Attesting an ERC-8004 agent)
 *
 * ```ts import.meta.vitest
 * import { AgentRegistration, Write } from "@ensforge/sdk"
 *
 * const write = AgentRegistration.add({
 *   name: "agent.eth",
 *   registry: { chainId: 1, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" },
 *   agentId: 167n
 * })
 *
 * write.operation // => "AgentRegistration.add"
 * Write.isWrite(write) // => true
 * ```
 *
 * @see remove
 * @stability unstable
 * @category writing
 * @since 1.3.0
 */
export const add = (options: add.Options): Write.Write<void, Records.set.ErrorType> =>
  agentRecord("AgentRegistration.add", options, options.value ?? "1")

/**
 * Types of `AgentRegistration.remove`.
 *
 * @stability unstable
 * @since 1.3.0
 */
export declare namespace remove {
  /**
   * Options for `AgentRegistration.remove`.
   *
   * @stability unstable
   * @category models
   * @since 1.3.0
   */
  export interface Options extends AgentInput {
    readonly name: string
  }
}

/**
 * Withdraws a name's attestation of an agent: deletes the agent's ENSIP-25 text record.
 *
 * **Details**
 *
 * It is `Records.set` with the text record set to `null`, and checks and fails as it does.
 *
 * **Example** (Withdrawing an attestation)
 *
 * ```ts import.meta.vitest
 * import { AgentRegistration } from "@ensforge/sdk"
 *
 * const write = AgentRegistration.remove({
 *   name: "agent.eth",
 *   registry: { chainId: 1, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" },
 *   agentId: 167n
 * })
 *
 * write.operation // => "AgentRegistration.remove"
 * ```
 *
 * @see add
 * @stability unstable
 * @category writing
 * @since 1.3.0
 */
export const remove = (options: remove.Options): Write.Write<void, Records.set.ErrorType> =>
  agentRecord("AgentRegistration.remove", options, null)
