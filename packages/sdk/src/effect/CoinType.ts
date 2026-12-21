/**
 * Coin types (SLIP-44, ENSIP-9, ENSIP-11): the numbers address records are keyed by, and the address encodings of
 * each coin. The same values as the Promise API, except that `encodeAddress` and `decodeAddress` are effects.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Effect from "effect/Effect"
import type * as Result from "effect/Result"
import type { Hex } from "viem"

import * as Root from "../CoinType.ts"
import type * as InputError from "../InputError.ts"
import * as addressRecord from "../internal/coinType/addressRecord.ts"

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
 * A coin address records can hold, as an address picker lists it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Coin = Root.Coin

/**
 * Every coin ensforge reads and writes addresses of, by ascending coin type; see `CoinType.list` in the Promise API.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const list: () => ReadonlyArray<Coin> = Root.list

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
 * An address as the bytes an address record stores (ENSIP-9), loading a non-EVM coin's codec on first use; see
 * `CoinType.encodeAddress` in the Promise API.
 *
 * **Example** (Bitcoin)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk/effect"
 * import { Effect } from "effect"
 *
 * await Effect.runPromise(CoinType.encodeAddress(0n, "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa")) // => "0x76a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1888ac"
 * ```
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encodeAddress: (coinType: CoinType, address: string) => Effect.Effect<Hex, InputError.InputError> = (
  coinType,
  address
) => addressRecord.encodeAddress(coinType, address)

/**
 * The address an address record's bytes encode, loading a non-EVM coin's codec on first use; `null` for an empty
 * record or the EVM zero address. See `CoinType.decodeAddress` in the Promise API.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decodeAddress: (coinType: CoinType, data: Hex) => Effect.Effect<string | null, InputError.InputError> = (
  coinType,
  data
) => addressRecord.decodeAddress(coinType, data)
