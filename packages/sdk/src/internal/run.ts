import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"

import { isForeign } from "./errors/foreign.ts"
import { fromViem } from "./errors/fromViem.ts"

/**
 * The options every Promise function accepts besides its own.
 *
 * @internal
 */
export interface RunOptions {
  /** Aborts the call: it rejects with `signal.reason` and stops its RPC requests. */
  readonly signal?: AbortSignal | undefined
}

// The one place the Promise API runs effects. Every Promise function goes through it, so they share one contract: an
// aborted signal rejects with `signal.reason`, a typed failure rejects with the same error instance the Effect API
// fails with, and a defect (a bug) rejects with what was thrown, except a viem or ox error that escaped translation,
// which rejects as the ensforge error it stands for.
/** @internal */
export const run = <A, E>(effect: Effect.Effect<A, E>, options?: RunOptions): Promise<A> => {
  const signal = options?.signal
  if (signal?.aborted) return Promise.reject(signal.reason)

  return Effect.runPromiseExit(effect, signal === undefined ? undefined : { signal }).then((exit) => {
    if (Exit.isSuccess(exit)) return exit.value
    if (signal?.aborted && Cause.hasInterrupts(exit.cause)) throw signal.reason

    const failure = Cause.squash(exit.cause)
    if (!Cause.hasFails(exit.cause) && isForeign(failure)) throw fromViem(failure, {})

    throw failure
  })
}
