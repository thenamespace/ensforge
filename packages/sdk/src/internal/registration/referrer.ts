import * as Result from "effect/Result"
import { type Hex, isHex, pad, zeroHash } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"

/**
 * The 32-byte referrer: 1 to 32 bytes of hex, left padded, so an address becomes the ENS app's tag for it (L9).
 *
 * @internal
 */
export const referrerOf = (
  input: Hex | undefined,
  context: EnsforgeError.Context
): Result.Result<Hex, InputError.InputError> => {
  if (input === undefined) return Result.succeed(zeroHash)
  if (isHex(input, { strict: true }) && input.length > 2 && input.length <= 66) {
    return Result.succeed(pad(input, { size: 32 }))
  }

  return Result.fail(
    new InputError.InputError({
      reason: new InputError.InvalidArgument({
        argument: "referrer",
        input,
        detail: "a referrer is 1 to 32 bytes of hex"
      }),
      ...context
    })
  )
}
