import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"

// The one place @ensforge/react runs effects (`ensforge/no-effect-run`), as `internal/run.ts` is in the sdk: an aborted
// signal rejects with `signal.reason`, and any other failure rejects with the error the Effect failed with, the same
// instance the sdk's Promise API rejects with.
/** @internal */
export const runPromise = <A, E>(
  effect: Effect.Effect<A, E>,
  options?: { readonly signal?: AbortSignal | undefined }
): Promise<A> => {
  const signal = options?.signal
  if (signal?.aborted) return Promise.reject(signal.reason)

  return Effect.runPromiseExit(effect, signal === undefined ? undefined : { signal }).then((exit) => {
    if (Exit.isSuccess(exit)) return exit.value
    if (signal?.aborted && Cause.hasInterrupts(exit.cause)) throw signal.reason

    throw Cause.squash(exit.cause)
  })
}
