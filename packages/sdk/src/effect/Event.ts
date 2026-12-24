/**
 * ENS events: a name's history read from the chain, new events as they happen, and the ENS events in logs and
 * receipts, across ENSv1 and ENSv2.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"

import type * as EnsforgeError from "../EnsforgeError.ts"
import type * as Root from "../Event.ts"
import * as decoding from "../internal/event/decode.ts"
import * as reads from "../internal/event/get.ts"
import { batches } from "../internal/event/watch.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * The kind of an event, as the bigname indexer names it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Type = Root.Type

/**
 * What an event did, as the bigname indexer names it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Action = Root.Action

/**
 * One ENS event, in the same shape for ENSv1 and ENSv2.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Event = Root.Event

/**
 * Reads the ENS events of a name over a block range; see `Event.get` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = (
  options: Root.get.Parameters
): Effect.Effect<ReadonlyArray<Event>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.get(ens, options))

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
     * The time between polls.
     *
     * @default the client's `pollingInterval`
     */
    readonly pollingInterval?: Duration.Input | undefined
  }
}

/**
 * A name's new ENS events as blocks arrive, one element per event.
 *
 * **Details**
 *
 * - It polls the latest block on `Schedule.spaced(pollingInterval)` and reads the blocks after the last poll as
 *   `Event.get` does, so a resolver or registry change while watching is followed from the next block. Polls never
 *   overlap.
 * - The watch starts at the latest block when the stream starts: earlier events are not emitted.
 * - Each block is read once. Events in a block that replaces one already read, when the chain reorganizes, are not
 *   emitted, and the events of the replaced block are not taken back. Watch the name's state with `Name.watch`.
 * - The first failed poll fails the stream. Retry it with `Stream.retry`, or group events with
 *   `Stream.groupedWithin`.
 *
 * **Example** (Watching a name's records)
 *
 * ```ts
 * import { Ensforge, Event } from "@ensforge/sdk/effect"
 * import { Effect, Stream } from "effect"
 * import { mainnet } from "viem/chains"
 *
 * const program = Event.watch({ name: "nick.eth", types: ["record"] }).pipe(
 *   Stream.take(1),
 *   Stream.runCollect,
 *   Effect.provide(Ensforge.layer({ chain: mainnet }))
 * )
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const watch = (options: watch.Options): Stream.Stream<Event, EnsforgeError.EnsforgeError, Ensforge> =>
  Stream.unwrap(Effect.map(Ensforge, (ens) => Stream.flattenIterable(batches(ens, options))))

/**
 * Picks the ENS events out of logs or transaction receipts, without any request; see `Event.decode` in the Promise
 * API.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decode = (options: Root.decode.Parameters): Effect.Effect<ReadonlyArray<Event>, never, Ensforge> =>
  Effect.map(Ensforge, (ens) => decoding.decode(ens, options))
