import { coinNameToTypeMap, coinTypeToNameMap } from "@ensdomains/address-encoder"
import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Rec from "effect/Record"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { maxUint256 } from "viem"

import type * as CoinType from "../../CoinType.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as InputError from "../../InputError.ts"
import { fromChainId, invalidCoinType, toChainId } from "./coinType.ts"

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
  if (Predicate.isBigInt(input)) {
    return input < BigInt(0) || input > maxUint256 ? invalidCoinType(input, context) : Result.succeed(input)
  }
  if (Predicate.isObject(input)) return fromChainId(input.chainId, context)

  // Symbols are lowercase except the SLIP-44 EVM coins (`etcLegacy`), so the exact spelling is tried first.
  const coinTypes: Readonly<Record<string, number>> = coinNameToTypeMap

  return Rec.get(coinTypes, input).pipe(
    Option.orElse(() => Rec.get(coinTypes, Str.toLowerCase(input))),
    Option.match({
      onNone: () => invalidCoinType(input, context),
      onSome: (coinType) => Result.succeed(BigInt(coinType))
    })
  )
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

/**
 * Every coin address-encoder knows, by ascending coin type.
 *
 * @internal
 */
export const list = (): ReadonlyArray<CoinType.Coin> => {
  const names: Readonly<Record<string, readonly [symbol: string, name: string]>> = coinTypeToNameMap

  return Arr.sort(
    Object.entries(names).map(([coinType, [symbol, name]]) => ({
      coinType: BigInt(coinType),
      symbol,
      name,
      chainId: toChainId(BigInt(coinType))
    })),
    Order.mapInput(Order.BigInt, (coin: CoinType.Coin) => coin.coinType)
  )
}
