/**
 * Coin types (SLIP-44, ENSIP-9, ENSIP-11): the numbers address records are keyed by, and the address encodings of
 * each coin.
 *
 * **Details**
 *
 * The helpers that can fail come as pairs: `x` returns a `Result`, `xUnsafe` throws its `InputError`.
 * `encodeAddress` and `decodeAddress` load a non-EVM coin's codec on first use, so they return a `Promise` here and an
 * `Effect` in the Effect API.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Result from "effect/Result"
import type { Hex } from "viem"

import type * as InputError from "./InputError.ts"
import * as addressRecord from "./internal/coinType/addressRecord.ts"
import * as internal from "./internal/coinType/coinType.ts"
import * as registry from "./internal/coinType/registry.ts"
import { run } from "./internal/run.ts"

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
export const fromInput = (input: Input): Result.Result<CoinType, InputError.InputError> => registry.fromInput(input)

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
export const toSymbol: (coinType: CoinType) => string | null = registry.toSymbol

/**
 * A coin address records can hold, as an address picker lists it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Coin {
  readonly coinType: CoinType
  /** The symbol `fromInput` takes, such as `"btc"` or `"base"`. */
  readonly symbol: string
  /** The coin's or chain's name, such as `"Bitcoin"` or `"Base"`. */
  readonly name: string
  /** The EVM chain, or `null` for other coins. */
  readonly chainId: number | null
}

/**
 * Every coin ensforge reads and writes addresses of, by ascending coin type: SLIP-44 coins, then EVM chains.
 *
 * **Details**
 *
 * - The list is address-encoder's. Coins whose name starts with `[LEGACY]` are EVM chains' old SLIP-44 coin types;
 *   new records use the chain's ENSIP-11 coin type.
 * - Coin type `0x80000000` (symbol `default`, chain 0) is ENSIP-19's default EVM address: every EVM chain without an
 *   address of its own reads it.
 *
 * **Example** (An address picker)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 *
 * const coins = CoinType.list()
 *
 * coins.find((coin) => coin.symbol === "btc") // => { coinType: 0n, symbol: "btc", name: "Bitcoin", chainId: null }
 * coins.find((coin) => coin.chainId === 8453)?.name // => "Base"
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const list: () => ReadonlyArray<Coin> = registry.list

/**
 * An address as the bytes an address record stores (ENSIP-9).
 *
 * **Details**
 *
 * EVM addresses are their 20 bytes for every EVM coin; a mixed-case EVM address must carry a valid EIP-55 checksum.
 * Other coins use their own encoding, and load only their own codec. Rejects with `InputError` (`InvalidAddress`) for
 * an address the coin rejects, and (`InvalidCoinType`) for a coin without a codec.
 *
 * **Example** (Encoding addresses)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 *
 * const vitalik = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
 *
 * await CoinType.encodeAddress(60n, vitalik) // => "0xd8da6bf26964af9d7eed9e03e53415d37aa96045"
 * await CoinType.encodeAddress(0n, "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa") // => "0x76a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1888ac"
 * ```
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encodeAddress = (coinType: CoinType, address: string): Promise<Hex> =>
  run(addressRecord.encodeAddress(coinType, address))

/**
 * The address an address record's bytes encode.
 *
 * **Details**
 *
 * Resolves to `null` for an empty record and for the EVM zero address, which ENSv1 resolvers store to delete an
 * address. EVM addresses come back checksummed. Other coins load only their own codec. Rejects with `InputError`
 * (`InvalidAddress`) for bytes the coin cannot decode, and (`InvalidCoinType`) for a coin without a codec.
 *
 * **Example** (Decoding addresses)
 *
 * ```ts import.meta.vitest
 * import { CoinType } from "@ensforge/sdk"
 *
 * await CoinType.decodeAddress(60n, "0xd8da6bf26964af9d7eed9e03e53415d37aa96045") // => "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
 * await CoinType.decodeAddress(0n, "0x76a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1888ac") // => "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"
 * await CoinType.decodeAddress(60n, "0x") // => null
 * ```
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decodeAddress = (coinType: CoinType, data: Hex): Promise<string | null> =>
  run(addressRecord.decodeAddress(coinType, data))
