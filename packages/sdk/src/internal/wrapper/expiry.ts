import * as Result from "effect/Result"
import { maxUint64 } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"

/**
 * An expiry as the NameWrapper and ENSv2 registries store it: a `uint64` of seconds.
 *
 * @internal
 */
export const requireExpiry = (
  expiry: bigint,
  context: EnsforgeError.Context
): Result.Result<bigint, InputError.InputError> =>
  expiry >= BigInt(0) && expiry <= maxUint64
    ? Result.succeed(expiry)
    : Result.fail(
      new InputError.InputError({
        reason: new InputError.InvalidExpiry({ detail: "an expiry is a number of seconds from 0 to 2^64 - 1" }),
        ...context
      })
    )
