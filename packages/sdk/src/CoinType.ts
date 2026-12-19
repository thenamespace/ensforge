/**
 * Coin types (SLIP-44, ENSIP-9, ENSIP-11): the numbers address records are keyed by, and the address encodings of
 * each coin.
 *
 * **Details**
 *
 * The helpers that can fail come as pairs: `x` returns a `Result`, `xUnsafe` throws its `InputError`. Both APIs
 * export the same values.
 *
 * @stability stable
 * @since 1.3.0
 */
import { getCoderByCoinType } from "@ensdomains/address-encoder"
import * as Result from "effect/Result"
import type { Hex } from "viem"

import type * as InputError from "./InputError.ts"
import * as internal from "./internal/coinType/coinType.ts"

/**
 * A coin type: 60 for ETH, `0x80000000 | chainId` for other EVM chains (ENSIP-11), the SLIP-44 number otherwise.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type CoinType = bigint

/**
 * A coin as functions take it: a symbol (`"btc"`), a coin type (`0n`), or an EVM chain (`{ chainId: 8453 }`).
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Input = string | bigint | { readonly chainId: number }

// Every coin's codec at once: record reads load only the codecs they decode with.
const coderOf = (coinType: CoinType): internal.Coder | undefined => {
  if (internal.isEvm(coinType)) return undefined

  try {
    return getCoderByCoinType(Number(coinType))
  } catch {
    return undefined
  }
}

/**
 * The coin type of a symbol, number or EVM chain.
 *
 * **Details**
 *
 * Symbols are matched as written, then in lowercase. Fails with `InputError` (`InvalidCoinType`) for an unknown
 * symbol, a negative number, or a chain ID outside ENSIP-11's range.
 *
 * **Example** (Coin types)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.getOrThrow(CoinType.fromInput("BTC")) // => 0n
 * Result.getOrThrow(CoinType.fromInput({ chainId: 8453 })) // => 2147492101n
 * Result.isFailure(CoinType.fromInput("nope")) // => true
 * ```
 *
 * @see fromInputUnsafe
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromInput = (input: Input): Result.Result<CoinType, InputError.InputError> => internal.fromInput(input)

/**
 * The coin type of a symbol, number or EVM chain, throwing when there is none.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidCoinType`) for an unknown symbol, a negative number or a chain ID out of range.
 *
 * **Example** (Coin types)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 *
 * CoinType.fromInputUnsafe("eth") // => 60n
 * ```
 *
 * @see fromInput
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromInputUnsafe = (input: Input): CoinType => Result.getOrThrow(fromInput(input))

/**
 * The coin type of an EVM chain: 60 for Ethereum mainnet, `0x80000000 | chainId` otherwise (ENSIP-11).
 *
 * **Details**
 *
 * Fails with `InputError` (`InvalidCoinType`) for a chain ID that is not a safe integer below `2^31`.
 *
 * **Example** (Chains)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.getOrThrow(CoinType.fromChainId(1)) // => 60n
 * Result.getOrThrow(CoinType.fromChainId(10)) // => 2147483658n
 * ```
 *
 * @see fromChainIdUnsafe
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromChainId = (chainId: number): Result.Result<CoinType, InputError.InputError> =>
  internal.fromChainId(chainId)

/**
 * The coin type of an EVM chain, throwing for a chain ID out of range.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidCoinType`) for a chain ID that is not a safe integer below `2^31`.
 *
 * **Example** (Base)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 *
 * CoinType.fromChainIdUnsafe(8453) // => 2147492101n
 * ```
 *
 * @see fromChainId
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromChainIdUnsafe = (chainId: number): CoinType => Result.getOrThrow(fromChainId(chainId))

/**
 * Checks whether a coin type is an EVM chain.
 *
 * **Example** (EVM coins)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 *
 * CoinType.isEvm(60n) // => true
 * CoinType.isEvm(0n) // => false
 * ```
 *
 * @stability stable
 * @category predicates
 * @since 1.3.0
 */
export const isEvm: (coinType: CoinType) => boolean = internal.isEvm

/**
 * The EVM chain of a coin type, or `null` for other coins.
 *
 * **Example** (Chains)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 *
 * CoinType.toChainId(60n) // => 1
 * CoinType.toChainId(2147492101n) // => 8453
 * CoinType.toChainId(0n) // => null
 * ```
 *
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const toChainId: (coinType: CoinType) => number | null = internal.toChainId

/**
 * The symbol of a coin type, or `null` when none is known.
 *
 * **Example** (Symbols)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 *
 * CoinType.toSymbol(0n) // => "btc"
 * CoinType.toSymbol(123456789n) // => null
 * ```
 *
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const toSymbol: (coinType: CoinType) => string | null = internal.toSymbol

/**
 * An address as the bytes an address record stores (ENSIP-9).
 *
 * **Details**
 *
 * EVM addresses are their 20 bytes for every EVM coin; a mixed-case EVM address must carry a valid EIP-55 checksum.
 * Other coins use their own encoding. Fails with `InputError` (`InvalidAddress`) for an address the coin rejects, and
 * (`InvalidCoinType`) for a coin without a codec.
 *
 * **Gotchas**
 *
 * - Loads every coin's codec. Record reads and writes load only the codecs they need, so prefer them when the size
 *   of the bundle matters.
 *
 * **Example** (Encoding addresses)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * const vitalik = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
 *
 * Result.getOrThrow(CoinType.encodeAddress(60n, vitalik)) // => "0xd8da6bf26964af9d7eed9e03e53415d37aa96045"
 * Result.isFailure(CoinType.encodeAddress(60n, "0xd8DA6BF26964aF9D7eEd9e03E53415D37aA96045")) // => true
 * ```
 *
 * @see encodeAddressUnsafe
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encodeAddress = (coinType: CoinType, address: string): Result.Result<Hex, InputError.InputError> =>
  internal.encodeAddress(coinType, address, coderOf(coinType))

/**
 * An address as the bytes an address record stores, throwing when the coin rejects it.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidAddress`) for an address the coin rejects, and (`InvalidCoinType`) for a coin
 *   without a codec.
 *
 * **Example** (Bitcoin)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 *
 * const genesis = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"
 *
 * CoinType.encodeAddressUnsafe(0n, genesis) // => "0x76a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1888ac"
 * ```
 *
 * @see encodeAddress
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encodeAddressUnsafe = (coinType: CoinType, address: string): Hex =>
  Result.getOrThrow(encodeAddress(coinType, address))

/**
 * The address an address record's bytes encode.
 *
 * **Details**
 *
 * Succeeds with `null` for an empty record and for the EVM zero address, which ENSv1 resolvers store to delete an
 * address. EVM addresses come back checksummed. Fails with `InputError` (`InvalidAddress`) for bytes the coin cannot
 * decode, and (`InvalidCoinType`) for a coin without a codec.
 *
 * **Example** (Decoding addresses)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * const bytes = "0xd8da6bf26964af9d7eed9e03e53415d37aa96045"
 *
 * Result.getOrThrow(CoinType.decodeAddress(60n, bytes)) // => "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
 * Result.getOrThrow(CoinType.decodeAddress(60n, "0x")) // => null
 * ```
 *
 * @see decodeAddressUnsafe
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decodeAddress = (coinType: CoinType, data: Hex): Result.Result<string | null, InputError.InputError> =>
  internal.decodeAddress(coinType, data, coderOf(coinType))

/**
 * The address an address record's bytes encode, throwing when the coin cannot decode them.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidAddress`) for bytes the coin cannot decode, and (`InvalidCoinType`) for a coin
 *   without a codec.
 *
 * **Example** (Bitcoin)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 *
 * const script = "0x76a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1888ac"
 *
 * CoinType.decodeAddressUnsafe(0n, script) // => "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"
 * ```
 *
 * @see decodeAddress
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decodeAddressUnsafe = (coinType: CoinType, data: Hex): string | null =>
  Result.getOrThrow(decodeAddress(coinType, data))
