import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { getBlock } from "viem/actions"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import { fromViem } from "../errors/fromViem.ts"

/**
 * Waits for a step's `waitFor` in chain time: until a block's timestamp reaches `since + seconds`. `since` is the
 * step's own, else the timestamp of `confirmedIn` (the block that confirmed the step before), else the latest block's.
 *
 * **Details**
 *
 * Chain time can run ahead of wall time (devnets, forks), so the latest block is checked again every polling
 * interval instead of sleeping the whole difference. The sleep is Effect's, so tests move it with `TestClock`.
 *
 * @internal
 */
export const waitFor = Effect.fnUntraced(function*(
  client: Ensforge.ViemClient,
  wait: NonNullable<Plan.Step["waitFor"]>,
  confirmedIn: bigint | undefined,
  context: EnsforgeError.Context
): Effect.fn.Return<void, EnsforgeError.EnsforgeError> {
  const block = (options: { readonly blockNumber: bigint } | { readonly blockTag: "latest" }) =>
    Effect.tryPromise({ try: () => getBlock(client, options), catch: (error) => fromViem(error, context) })

  const since = wait.since ??
    (yield* block(confirmedIn === undefined ? { blockTag: "latest" } : { blockNumber: confirmedIn })).timestamp
  const until = since + wait.seconds

  for (;;) {
    const latest = yield* block({ blockTag: "latest" })
    if (latest.timestamp >= until) return

    const remaining = Duration.seconds(Math.max(1, Number(until - latest.timestamp)))
    yield* Effect.sleep(Duration.min(remaining, Duration.millis(client.pollingInterval)))
  }
})
