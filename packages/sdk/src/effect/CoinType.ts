/**
 * Coin types (SLIP-44, ENSIP-9, ENSIP-11): the numbers address records are keyed by, and the address encodings of
 * each coin. The same values as the Promise API.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Result from "effect/Result"
import type { Hex } from "viem"

import * as Root from "../CoinType.ts"
import type * as InputError from "../InputError.ts"

/**
 * A coin type: 60 for ETH, `0x80000000 | chainId` for other EVM chains (ENSIP-11), the SLIP-44 number otherwise.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type CoinType = Root.CoinType

/**
 * A coin as functions take it: a symbol, a coin type, or an EVM chain.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Input = Root.Input

/**
 * The coin type of a symbol, number or EVM chain; see `CoinType.fromInput` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromInput: (input: Input) => Result.Result<CoinType, InputError.InputError> = Root.fromInput

/**
 * The coin type of a symbol, number or EVM chain, throwing when there is none.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromInputUnsafe: (input: Input) => CoinType = Root.fromInputUnsafe

/**
 * The coin type of an EVM chain (ENSIP-11).
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromChainId: (chainId: number) => Result.Result<CoinType, InputError.InputError> = Root.fromChainId

/**
 * The coin type of an EVM chain, throwing for a chain ID out of range.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromChainIdUnsafe: (chainId: number) => CoinType = Root.fromChainIdUnsafe

/**
 * Checks whether a coin type is an EVM chain.
 *
 * @stability stable
 * @category predicates
 * @since 1.3.0
 */
export const isEvm: (coinType: CoinType) => boolean = Root.isEvm

/**
 * The EVM chain of a coin type, or `null` for other coins.
 *
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const toChainId: (coinType: CoinType) => number | null = Root.toChainId

/**
 * The symbol of a coin type, or `null` when none is known.
 *
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const toSymbol: (coinType: CoinType) => string | null = Root.toSymbol

/**
 * An address as the bytes an address record stores (ENSIP-9).
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encodeAddress: (coinType: CoinType, address: string) => Result.Result<Hex, InputError.InputError> =
  Root.encodeAddress

/**
 * An address as the bytes an address record stores, throwing when the coin rejects it.
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encodeAddressUnsafe: (coinType: CoinType, address: string) => Hex = Root.encodeAddressUnsafe

/**
 * The address an address record's bytes encode; `null` for an empty record or the EVM zero address.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decodeAddress: (coinType: CoinType, data: Hex) => Result.Result<string | null, InputError.InputError> =
  Root.decodeAddress

/**
 * The address an address record's bytes encode, throwing when the coin cannot decode them.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decodeAddressUnsafe: (coinType: CoinType, data: Hex) => string | null = Root.decodeAddressUnsafe
