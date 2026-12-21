import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Event from "../../Event.ts"
import { parts as toParts } from "../name/parts.ts"
import * as Reader from "../rpc/reader.ts"
import { history, latestBlock } from "./get.ts"

/**
 * The new events of a name, one batch per poll that found any. Each poll reads the head block, then the blocks after
 * the last poll's head, like `Event.get`, so a resolver or registry change while watching is followed from the next
 * block. Polls run one at a time, `pollingInterval` apart; the first only marks where the watch starts.
 *
 * With `onPollError`, a failed poll is reported to it and polled again after the interval, from the same block; without
 * it, the first failure ends the stream. An invalid name always ends it, before any poll.
 *
 * @internal
 */
export const batches = (
  ens: Ensforge.Ensforge,
  options: {
    readonly name: string
    readonly types?: ReadonlyArray<Event.Type> | undefined
    readonly pollingInterval?: Duration.Input | undefined
    readonly onPollError?: ((error: EnsforgeError.EnsforgeError) => Effect.Effect<void>) | undefined
  }
): Stream.Stream<ReadonlyArray<Event.Event>, EnsforgeError.EnsforgeError> =>
  Stream.unwrap(Effect.gen(function*() {
    const context = { operation: "Event.watch", ensName: options.name }
    const parts = yield* Effect.fromResult(toParts(options.name, context))
    const reader = yield* Effect.fromResult(Reader.make(ens, {}, context))
    const spaced = Schedule.spaced(options.pollingInterval ?? Duration.millis(reader.client.pollingInterval))
    // Kept outside the polling stream, so a retried poll reads from where the failed one would have.
    let last: bigint | undefined

    const poll = Effect.gen(function*() {
      const head = yield* latestBlock(reader)
      if (last === undefined || head <= last) {
        last ??= head

        return []
      }

      const events = yield* history(ens, parts, { fromBlock: last + BigInt(1), toBlock: head }, {
        types: options.types,
        context
      })
      last = head

      return events
    })
    const polls = Stream.fromEffectSchedule(poll, spaced)
    const { onPollError } = options

    return Stream.filter(
      onPollError === undefined ? polls : polls.pipe(Stream.tapError(onPollError), Stream.retry(spaced)),
      (events) => events.length > 0
    )
  }))
