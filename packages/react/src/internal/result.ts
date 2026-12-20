import * as Cause from "effect/Cause"
import * as AsyncResult from "effect/reactivity/AsyncResult"

/**
 * The error of a failed result: the read's typed failure, or a defect as is, the value the sdk's Promise API rejects
 * with.
 *
 * @internal
 */
export const errorOf = <E>(result: AsyncResult.AsyncResult<unknown, E>): E | undefined =>
  // A defect is surfaced as the error, as the Promise API rejects with it, whatever the error type says.
  AsyncResult.isFailure(result) ? Cause.squash(result.cause) as E : undefined
