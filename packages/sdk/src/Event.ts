/**
 * ENS events: a name's history read from the chain, new events as they happen, and the ENS events in logs and
 * receipts, across ENSv1 and ENSv2.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type { Address, Hex, Log, TransactionReceipt } from "viem"

import type * as Ensforge from "./Ensforge.ts"
import type * as EnsforgeError from "./EnsforgeError.ts"
import * as decoding from "./internal/event/decode.ts"
import * as reads from "./internal/event/get.ts"
import { batches } from "./internal/event/watch.ts"
import { run, subscribe } from "./internal/run.ts"

/**
 * The kind of an event, as the bigname indexer names it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Type =
  | "registration"
  | "renewal"
  | "release"
  | "expiry"
  | "transfer"
  | "authority"
  | "resolver"
  | "record"
  | "primary_name"
  | "permission"
  | "subregistry"
  | "migration"
  | "reservation"
  | "token"
  | "contract"

/**
 * What an event did, as the bigname indexer names it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Action =
  | "registration_granted"
  | "registration_renewed"
  | "registration_released"
  | "registration_reserved"
  | "expiry_changed"
  | "token_transferred"
  | "token_regenerated"
  | "authority_changed"
  | "resolver_changed"
  | "record_changed"
  | "record_version_changed"
  | "resolver_record_linked"
  | "primary_name_recorded"
  | "reverse_claimed"
  | "permission_changed"
  | "operator_approval_changed"
  | "subregistry_changed"
  | "migration_applied"
  | "name_wrapped"
  | "name_unwrapped"
  | "registry_created"
  | "registry_parent_changed"
  | "contract_upgraded"

/**
 * One ENS event, in the same shape for ENSv1 and ENSv2.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Event {
  readonly type: Type
  readonly action: Action
  /** The Solidity event's name, such as `LabelRegistered`. */
  readonly event: string
  /** The protocol of the emitting contract; `null` for a contract the deployment does not list, such as a resolver. */
  readonly protocol: "v1" | "v2" | null
  /** The emitting contract. */
  readonly contract: Address
  /** The name the event is about, when the event spells it or the read was for one name. */
  readonly name: string | null
  /** The ENS node of a node-keyed event. */
  readonly node: Hex | null
  /** The decoded event arguments, by parameter name. */
  readonly args: Readonly<Record<string, unknown>>
  readonly blockNumber: bigint
  readonly transactionHash: Hex
  readonly logIndex: number
}

/**
 * Reads the ENS events of a name over a block range, across ENSv1 and ENSv2, in chain order.
 *
 * **Details**
 *
 * - It reads the contracts that hold the name at `toBlock`: the ENSv1 registry, `.eth` registrar and controllers,
 *   NameWrapper, DNS registrar and resolver, and the ENSv2 registry (following token regenerations), `.eth` registrar,
 *   resolver and subregistry.
 * - ENSv1 record events also come from every resolver the range sets for the name, so records on a resolver it left,
 *   cleared or migrated away from stay in the history. A resolver set before `fromBlock` and left after it is not
 *   seen: start the range before the resolver was set.
 * - Ranges the RPC provider rejects are split in half. Past `maxRequests` `eth_getLogs` requests it fails with
 *   `ChainError` (`LogRangeTooLarge`) instead of sending more.
 * - Fails with `InputError` (`InvalidName`) for an invalid name, and with `InputError` (`InvalidArgument`) when
 *   `fromBlock` is after `toBlock`. A numeric `toBlock` is checked before any request.
 * - Registrations, renewals and transfers are part of the history: from the `.eth` registrars and controllers of
 *   both protocols, and from ENSv2's renewer of ENSv1 names, whose event carries the payment. Controllers ENSv1
 *   retired (mainnet's before 2023) are not read: the `.eth` registrar's events still show those registrations, without
 *   their cost.
 * - NameWrapper and ENSv2 tokens are not indexed by name in their transfer events. Over more than 5,000 blocks, only the
 *   transfers to or from the name's holder at `toBlock` are read for wrapped names, `.eth` second-level names and
 *   top-level names.
 * - A name's whole history, or an address's, needs an indexer: public RPCs limit log ranges.
 *
 * **Example** (Reading a name's recent events)
 *
 * ```ts
 * import { Ensforge, Event } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const events = await Event.get(ens, { name: "nick.eth", fromBlock: 24_000_000n, types: ["record"] })
 * ```
 *
 * @see watch
 * @see Indexer.getHistory for a name's whole history, from an indexer
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = (ens: Ensforge.Ensforge, options: get.Options): Promise<ReadonlyArray<Event>> =>
  run(reads.get(ens, options), options)

/**
 * Types of `Event.get`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace get {
  /**
   * What `Event.get` reads: the name, the block range, and the request budget.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters {
    readonly name: string
    /** The first block, included. */
    readonly fromBlock: bigint
    /**
     * The last block, included.
     *
     * @default "latest"
     */
    readonly toBlock?: bigint | "latest" | undefined
    /** Only events of these types. */
    readonly types?: ReadonlyArray<Type> | undefined
    /**
     * The most `eth_getLogs` requests to send.
     *
     * @default 500
     */
    readonly maxRequests?: number | undefined
  }

  /**
   * Options for `Event.get`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options extends Parameters {
    /** Aborts the read: it rejects with `signal.reason` and stops its RPC requests. */
    readonly signal?: AbortSignal | undefined
  }
}

/**
 * Calls `onEvents` with a name's new ENS events as blocks arrive, and returns the function that stops watching.
 *
 * **Details**
 *
 * - It polls the latest block every `pollingInterval` and reads the blocks after the last poll as `Event.get` does,
 *   so a resolver or registry change while watching is followed from the next block. Polls never overlap.
 * - The watch starts at the latest block when it is called: earlier events are not reported.
 * - Each block is read once. Events in a block that replaces one already read, when the chain reorganizes, are not
 *   reported, and the events of the replaced block are not taken back. Watch the name's state with `Name.watch`.
 * - A failed poll goes to `onError`, and the same blocks are read again at the next poll. An invalid name, or an
 *   error `onEvents` throws, stops the watch and goes to `onError`.
 *
 * **Example** (Watching a name's records)
 *
 * ```ts
 * import { Ensforge, Event } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const unwatch = Event.watch(ens, {
 *   name: "nick.eth",
 *   types: ["record"],
 *   onEvents: (events) => console.log(events),
 *   onError: (error) => console.error(error.message)
 * })
 * unwatch()
 * ```
 *
 * @see get
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const watch = (ens: Ensforge.Ensforge, options: watch.Options): () => void => {
  const onError = (error: unknown) => options.onError?.(error as EnsforgeError.EnsforgeError)
  const stream = batches(ens, {
    name: options.name,
    types: options.types,
    pollingInterval: options.pollingInterval === undefined ? undefined : Duration.millis(options.pollingInterval),
    onPollError: (error) => Effect.sync(() => onError(error))
  })

  return subscribe(stream, { onItem: options.onEvents, onError })
}

/**
 * Types of `Event.watch`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace watch {
  /**
   * Options for `Event.watch`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /** Only events of these types. */
    readonly types?: ReadonlyArray<Type> | undefined
    /**
     * Milliseconds between polls.
     *
     * @default the client's `pollingInterval`
     */
    readonly pollingInterval?: number | undefined
    /** Called with the new events of each poll that found any, in chain order. */
    readonly onEvents: (events: ReadonlyArray<Event>) => void
    /** Called with each failure. Without it, failures are dropped. */
    readonly onError?: ((error: EnsforgeError.EnsforgeError) => void) | undefined
  }
}

/**
 * Picks the ENS events out of logs or transaction receipts, without any request.
 *
 * **Details**
 *
 * - Each event carries the indexer's `type` and `action`, the Solidity event name, the protocol, the emitter, the
 *   decoded arguments, and the name when the event spells it.
 * - Logs that are not ENS events, that do not decode, or that are still pending are skipped.
 *
 * **Example** (Decoding a text record change)
 *
 * ```ts import.meta.vitest
 * import { Ensforge, Event } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const [event] = Event.decode(ens, {
 *   logs: [{
 *     address: "0xF29100983E058B709F3D539b0c765937B804AC15",
 *     topics: [
 *       "0x448bc014f1536726cf8d54ff3d6481ed3cbc683c2591ca204274009afa09b1a1",
 *       "0x05a67c0ee82964c4f7394cdd47fee7f4d9503a23c09c38341779ea012afe6e00",
 *       "0xb68b5f5089998f2978a1dcc681e8ef27962b90d5c26c4c0b9c1945814ffa5ef0"
 *     ],
 *     data: "0x00000000000000000000000000000000000000000000000000000000000000400000000000000000000000000000000000000000000000000000000000000080000000000000000000000000000000000000000000000000000000000000000375726c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001368747470733a2f2f656e732e646f6d61696e7300000000000000000000000000",
 *     blockNumber: 24_000_000n,
 *     blockHash: "0x0000000000000000000000000000000000000000000000000000000000000001",
 *     transactionHash: "0x0000000000000000000000000000000000000000000000000000000000000002",
 *     transactionIndex: 0,
 *     logIndex: 0,
 *     removed: false
 *   }]
 * })
 *
 * event?.type // => "record"
 * event?.protocol // => "v1"
 * event?.args.value // => "https://ens.domains"
 * ```
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decode = (ens: Ensforge.Ensforge, options: decode.Parameters): ReadonlyArray<Event> =>
  decoding.decode(ens, options)

/**
 * Types of `Event.decode`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace decode {
  /**
   * What `Event.decode` reads: logs, the logs of receipts, or both, logs first.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters {
    readonly logs?: ReadonlyArray<Log> | undefined
    readonly receipts?: ReadonlyArray<TransactionReceipt> | undefined
  }
}
