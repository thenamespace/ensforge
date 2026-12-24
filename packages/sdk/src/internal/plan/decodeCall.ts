import type * as Option from "effect/Option"
import * as Result from "effect/Result"
import { type Abi, decodeFunctionData, type DecodeFunctionDataReturnType } from "viem"

import type * as Plan from "../../Plan.ts"

/**
 * Calldata decoded with `abi`, or `None` for a function it does not have.
 *
 * @internal
 */
export const decodeCall = <const A extends Abi>(
  abi: A,
  data: Plan.Call["data"]
): Option.Option<DecodeFunctionDataReturnType<A>> =>
  Result.getSuccess(Result.try(() => decodeFunctionData({ abi, data })))
