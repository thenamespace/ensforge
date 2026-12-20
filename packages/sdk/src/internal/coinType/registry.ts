import { coinNameToTypeMap, coinTypeToNameMap } from "@ensdomains/address-encoder"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Str from "effect/String"

import type * as CoinType from "../../CoinType.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as InputError from "../../InputError.ts"
import { fromChainId, invalidCoinType } from "./coinType.ts"

// The symbols address-encoder knows. Importing only its maps leaves its codecs out of the bundle (`coders.ts` loads
// them per coin).

/**
 * The coin type of a symbol, number or chain.
 *
 * @internal
 */
export const fromInput = (
  input: CoinType.Input,
  context?: EnsforgeError.Context
): Result.Result<bigint, InputError.InputError> => {
  if (Predicate.isBigInt(input)) return input < BigInt(0) ? invalidCoinType(input, context) : Result.succeed(input)
  if (Predicate.isObject(input)) return fromChainId(input.chainId, context)

  // Symbols are lowercase except the SLIP-44 EVM coins (`etcLegacy`), so the exact spelling is tried first.
  const coinTypes: Readonly<Record<string, number | undefined>> = coinNameToTypeMap
  const coinType = coinTypes[input] ?? coinTypes[Str.toLowerCase(input)]

  return coinType === undefined ? invalidCoinType(input, context) : Result.succeed(BigInt(coinType))
}

/**
 * The symbol of a coin type, or `null` when address-encoder knows none.
 *
 * @internal
 */
export const toSymbol = (coinType: bigint): string | null => {
  const names: Readonly<Record<string, ReadonlyArray<string> | undefined>> = coinTypeToNameMap

  return names[String(coinType)]?.[0] ?? null
}
