import * as Cause from "effect/Cause"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import type { Hex } from "viem"
import { getBlock, watchBlocks } from "viem/actions"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { fromViem } from "../errors/fromViem.ts"
import type * as Reader from "../rpc/reader.ts"

/**
 * A block at the head of the chain: what a watch needs to read at it and to tell whether the chain reorganized.
 *
 * @internal
 */
export interface Head {
  readonly number: bigint
  readonly hash: Hex
  readonly parentHash: Hex
  /** Unix seconds. */
  readonly timestamp: bigint
}

const toHead = (block: {
  readonly number: bigint | null
  readonly hash: Hex | null
  readonly parentHash: Hex
  readonly timestamp: bigint
}): Head | undefined =>
  block.number === null || block.hash === null
    ? undefined
    : { number: block.number, hash: block.hash, parentHash: block.parentHash, timestamp: block.timestamp }

const blockAt = (reader: Reader.Reader, at: { readonly blockNumber: bigint } | { readonly blockTag: "latest" }) =>
  Effect.tryPromise({
    try: () => getBlock(reader.client, { ...at, includeTransactions: false }),
    catch: (cause) => fromViem(cause, { ...reader.context, functionName: "eth_getBlockByNumber" })
  })

// The socket transports viem subscribes on: alone, or first in a fallback.
const subscribes = (reader: Reader.Reader): boolean => {
  const { transport } = reader.client
  const type = transport.type === "fallback"
    ? (transport as { readonly transports?: ReadonlyArray<{ readonly config: { readonly type: string } }> })
      .transports?.[0]?.config.type
    : transport.type

  return type === "webSocket" || type === "ipc"
}

/**
 * The chain's head block now, then each new head: from an `eth_subscribe` `newHeads` subscription on a WebSocket or
 * IPC transport, else from polling the latest block every `pollingInterval`. Polls never overlap, and a head is
 * emitted once. On a subscription only the newest head waits while a consumer is busy.
 *
 * @internal
 */
export const heads = (
  reader: Reader.Reader,
  pollingInterval: Duration.Input
): Stream.Stream<Head, EnsforgeError.EnsforgeError> => {
  const latest = Effect.map(blockAt(reader, { blockTag: "latest" }), toHead)
  const polled = Stream.fromEffectSchedule(latest, Schedule.spaced(pollingInterval))
  const subscribed = Stream.concat(
    Stream.fromEffect(latest),
    Stream.callback<Head | undefined, EnsforgeError.EnsforgeError>(
      (queue) =>
        Effect.acquireRelease(
          Effect.sync(() =>
            // viem subscribes, rather than polls, on the same transports as `subscribes`.
            watchBlocks(reader.client, {
              onBlock: (block) => Queue.offerUnsafe(queue, toHead(block)),
              onError: (cause) =>
                Queue.failCauseUnsafe(
                  queue,
                  Cause.fail(fromViem(cause, { ...reader.context, functionName: "eth_subscribe" }))
                )
            })
          ),
          (unwatch) => Effect.sync(unwatch)
        ),
      { bufferSize: 1, strategy: "sliding" }
    )
  )

  return (subscribes(reader) ? subscribed : polled).pipe(
    Stream.filter((head): head is Head => head !== undefined),
    Stream.changesWith((a, b) => a.hash === b.hash)
  )
}

/**
 * Whether the chain left `previous` behind: `next` does not build on it. A head that is not newer always counts, as
 * does a newer one whose chain no longer holds `previous`, which costs one block read when blocks were skipped.
 *
 * @internal
 */
export const reorganized = (
  reader: Reader.Reader,
  previous: Head,
  next: Head
): Effect.Effect<boolean, EnsforgeError.EnsforgeError> => {
  if (next.number <= previous.number) return Effect.succeed(true)
  if (next.number === previous.number + BigInt(1)) return Effect.succeed(next.parentHash !== previous.hash)

  return Effect.map(blockAt(reader, { blockNumber: previous.number }), (block) => block.hash !== previous.hash)
}
