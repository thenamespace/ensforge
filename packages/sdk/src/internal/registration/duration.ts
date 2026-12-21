import * as Result from "effect/Result"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"

const day = 86_400

// `BigInt` throws on a fraction, so a fractional count is rounded to the nearest second instead.

/** @internal */
export const days = (n: number | bigint): bigint =>
  typeof n === "bigint" ? n * BigInt(day) : BigInt(Math.round(n * day))

/** @internal */
export const years = (n: number | bigint): bigint =>
  typeof n === "bigint" ? n * BigInt(365 * day) : BigInt(Math.round(n * 365 * day))

// The ENS app's limit. It also keeps the expiry inside the registrar's `uint64`, which would overflow (and revert after
// the commitment was paid for) far later (L10).
const maxDuration = years(100)

/**
 * `duration` when it is a bigint number of seconds from 0 to 100 years; `InvalidDuration` otherwise. A duration
 * below the registrar's minimum is left to the registrar's own check (`DurationTooShort`).
 *
 * @internal
 */
export const requireDuration = (
  duration: unknown,
  argument: string,
  context: EnsforgeError.Context
): Result.Result<bigint, InputError.InputError> =>
  typeof duration === "bigint" && duration >= BigInt(0) && duration <= maxDuration
    ? Result.succeed(duration)
    : Result.fail(
      new InputError.InputError({
        reason: new InputError.InvalidDuration({
          input: duration,
          detail: typeof duration === "bigint" && duration > maxDuration
            ? `\`${argument}\` is at most 100 years`
            : `\`${argument}\` is a bigint number of seconds, such as \`Registration.years(1)\``
        }),
        ...context
      })
    )
