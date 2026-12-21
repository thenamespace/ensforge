/**
 * ERC-7930 interoperable addresses: a chain and an address on it, in one binary value. ENSIP-25 names agent
 * registries with them.
 *
 * **Details**
 *
 * - EVM chains (CAIP-350 chain type `0`, `eip155`) decode to a chain id and a checksummed address. Every other chain
 *   type decodes to its raw chain reference and address bytes.
 * - The helpers that can fail come as pairs: `x` returns a `Result`, `xUnsafe` throws its `InputError`. Both APIs
 *   export the same values.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Result from "effect/Result"
import type { Address, Hex } from "viem"

import type * as InputError from "./InputError.ts"
import * as internal from "./internal/interopAddress/interopAddress.ts"

/**
 * An interoperable address on an EVM chain. Either field may be absent, but not both: an address without a chain
 * means the same address on any EVM chain, and a chain without an address names the chain.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Evm {
  readonly _tag: "Evm"
  /** The EIP-155 chain id. */
  readonly chainId: number | null
  readonly address: Address | null
}

/**
 * An interoperable address on a chain that is not EVM, such as Solana (chain type `2`), as its raw bytes.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Other {
  readonly _tag: "Other"
  /** The CAIP-350 chain type: 2 bytes as a number. */
  readonly chainType: number
  /** The chain reference, serialized as the chain type's CAIP-350 profile says. */
  readonly chainReference: Hex | null
  /** The address, serialized as the chain type's CAIP-350 profile says. */
  readonly address: Hex | null
}

/**
 * A decoded ERC-7930 interoperable address.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type InteropAddress = Evm | Other

/**
 * What `InteropAddress.encode` takes: a chain id and an address for an EVM chain, or the raw bytes of another chain
 * type. A decoded `InteropAddress` is one.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Input = Input.Evm | Input.Other

/**
 * Types of `InteropAddress.Input`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace Input {
  /**
   * An EVM chain id, an address, or both.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Evm {
    readonly chainId?: number | null | undefined
    readonly address?: string | null | undefined
  }

  /**
   * A chain type other than EVM, with its chain reference, its address, or both, as bytes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Other {
    readonly chainType: number
    readonly chainReference?: Hex | null | undefined
    readonly address?: Hex | null | undefined
  }
}

/**
 * The ERC-7930 bytes of a chain and an address, as lowercase hex.
 *
 * **Details**
 *
 * - An EVM chain id is written big-endian in the fewest bytes, as CAIP-350 says.
 * - Fails with `InputError` (`InvalidInteropAddress`) for neither a chain nor an address, a chain id that is not a
 *   positive safe integer, an address that is not 20 bytes (or fails its checksum), or raw fields longer than 255
 *   bytes. Chain type `0` takes `chainId` and `address`, not raw bytes.
 *
 * **Example** (The ERC-8004 registry on Ethereum)
 *
 * ```ts import.meta.vitest
 * import { InteropAddress } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * const encoded = InteropAddress.encode({ chainId: 1, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" })
 *
 * Result.getOrThrow(encoded) // => "0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432"
 * Result.isFailure(InteropAddress.encode({})) // => true
 * ```
 *
 * @see encodeUnsafe
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encode = (input: Input): Result.Result<Hex, InputError.InputError> => internal.encode(input)

/**
 * The ERC-7930 bytes of a chain and an address, throwing when they cannot be encoded.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidInteropAddress`) for the input `InteropAddress.encode` fails on.
 *
 * **Example** (A chain without an address)
 *
 * ```ts import.meta.vitest
 * import { InteropAddress } from "@ensforge/sdk"
 *
 * InteropAddress.encodeUnsafe({ chainId: 11_155_111 }) // => "0x0001000003aa36a700"
 * ```
 *
 * @see encode
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encodeUnsafe = (input: Input): Hex => Result.getOrThrow(encode(input))

/**
 * The chain and address ERC-7930 bytes encode.
 *
 * **Details**
 *
 * - Upper- and lowercase hex both decode. EVM addresses come back checksummed.
 * - Fails with `InputError` (`InvalidInteropAddress`) for a version other than 1, lengths that do not match the
 *   bytes, neither a chain reference nor an address, and for EVM: a chain reference with leading zero bytes, an
 *   address that is not 20 bytes, or a chain id above `Number.MAX_SAFE_INTEGER`.
 *
 * **Example** (An EVM address)
 *
 * ```ts import.meta.vitest
 * import { InteropAddress } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * const decoded = Result.getOrThrow(InteropAddress.decode("0x00010000010114d8da6bf26964af9d7eed9e03e53415d37aa96045"))
 *
 * decoded._tag // => "Evm"
 * decoded._tag === "Evm" && decoded.chainId // => 1
 * decoded.address // => "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
 * Result.isFailure(InteropAddress.decode("0x0002")) // => true
 * ```
 *
 * @see decodeUnsafe
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decode = (data: string): Result.Result<InteropAddress, InputError.InputError> => internal.decode(data)

/**
 * The chain and address ERC-7930 bytes encode, throwing when they are not an interoperable address.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidInteropAddress`) for the bytes `InteropAddress.decode` fails on.
 *
 * **Example** (A Solana chain)
 *
 * ```ts import.meta.vitest
 * import { InteropAddress } from "@ensforge/sdk"
 *
 * const solana = InteropAddress.decodeUnsafe(
 *   "0x000100022045296998a6f8e2a784db5d9f95e18fc23f70441a1039446801089879b08c7ef000"
 * )
 *
 * solana._tag // => "Other"
 * solana._tag === "Other" && solana.chainType // => 2
 * solana.address // => null
 * ```
 *
 * @see decode
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decodeUnsafe = (data: string): InteropAddress => Result.getOrThrow(decode(data))
