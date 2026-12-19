import { coinNameToTypeMap, coinTypeToNameMap, getCoderByCoinType } from "@ensdomains/address-encoder"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { bytesToHex, getAddress, type Hex, hexToBytes, isAddress, isHex, size, zeroAddress } from "viem"

import type * as CoinType from "../../CoinType.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"

/**
 * A non-EVM coin's codec, from `@ensdomains/address-encoder`.
 *
 * @internal
 */
export interface Coder {
  readonly encode: (data: Uint8Array) => string
  readonly decode: (address: string) => Uint8Array
}

const ethCoinType = BigInt(60)
// ENSIP-11: EVM chains other than mainnet are `0x80000000 | chainId`.
const evmNamespace = BigInt(0x8000_0000)
const evmMax = BigInt(0xffff_ffff)

const invalidCoinType = (input: unknown, context?: EnsforgeError.Context) =>
  Result.fail(new InputError.InputError({ reason: new InputError.InvalidCoinType({ input }), ...context }))

const invalidAddress = (input: unknown, coinType: bigint, cause: unknown, context?: EnsforgeError.Context) =>
  Result.fail(
    new InputError.InputError({
      reason: new InputError.InvalidAddress({
        input,
        detail: Predicate.isError(cause) ? `coin ${coinType}: ${cause.message}` : `coin ${coinType}`,
        cause
      }),
      ...context
    })
  )

/**
 * The codec of a non-EVM coin, or `undefined` for EVM coins and coins address-encoder does not know.
 *
 * @internal
 */
export const coderOf = (coinType: bigint): Coder | undefined => {
  if (isEvm(coinType)) return undefined

  try {
    return getCoderByCoinType(Number(coinType))
  } catch {
    return undefined
  }
}

/**
 * Whether a coin type is an EVM chain: ETH, or ENSIP-11's `0x80000000 | chainId`.
 *
 * @internal
 */
export const isEvm = (coinType: bigint): boolean =>
  coinType === ethCoinType || (coinType >= evmNamespace && coinType <= evmMax)

/**
 * The coin type of an EVM chain: 60 for Ethereum mainnet, ENSIP-11's `0x80000000 | chainId` otherwise.
 *
 * @internal
 */
export const fromChainId = (
  chainId: number,
  context?: EnsforgeError.Context
): Result.Result<bigint, InputError.InputError> => {
  if (!Number.isSafeInteger(chainId) || chainId < 0 || BigInt(chainId) >= evmNamespace) {
    return invalidCoinType(chainId, context)
  }

  return Result.succeed(chainId === 1 ? ethCoinType : evmNamespace | BigInt(chainId))
}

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
 * The EVM chain of a coin type, or `null` for other coins.
 *
 * @internal
 */
export const toChainId = (coinType: bigint): number | null => {
  if (coinType === ethCoinType) return 1

  return isEvm(coinType) ? Number(coinType - evmNamespace) : null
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
 * An address as address-record bytes: 20 raw bytes for EVM coins, the coin's own encoding otherwise.
 *
 * @internal
 */
export const encodeAddress = (
  coinType: bigint,
  address: string,
  coder: Coder | undefined,
  context?: EnsforgeError.Context
): Result.Result<Hex, InputError.InputError> => {
  if (isEvm(coinType)) {
    // All-lowercase and all-uppercase addresses carry no checksum; mixed case must be EIP-55.
    const digits = Str.slice(2)(address)
    const unchecksummed = digits === Str.toLowerCase(digits) || digits === Str.toUpperCase(digits)

    return isAddress(address, { strict: !unchecksummed })
      ? Result.succeed(Str.toLowerCase(address) as Hex)
      : invalidAddress(address, coinType, undefined, context)
  }
  if (coder === undefined) return invalidCoinType(coinType, context)

  try {
    return Result.succeed(bytesToHex(coder.decode(address)))
  } catch (cause) {
    return invalidAddress(address, coinType, cause, context)
  }
}

/**
 * Address-record bytes as an address, or `null` when the record is empty or the EVM zero address.
 *
 * @internal
 */
export const decodeAddress = (
  coinType: bigint,
  data: Hex,
  coder: Coder | undefined,
  context?: EnsforgeError.Context
): Result.Result<string | null, InputError.InputError> => {
  if (data === "0x") return Result.succeed(null)

  if (isEvm(coinType)) {
    if (!isHex(data) || size(data) !== 20) return invalidAddress(data, coinType, undefined, context)

    // ENSv1 resolvers delete an ETH address by storing the zero address.
    return Result.succeed(data === zeroAddress ? null : getAddress(data))
  }
  if (coder === undefined) return invalidCoinType(coinType, context)

  try {
    return Result.succeed(coder.encode(hexToBytes(data)))
  } catch (cause) {
    return invalidAddress(data, coinType, cause, context)
  }
}
