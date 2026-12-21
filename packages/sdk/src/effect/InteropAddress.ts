/**
 * ERC-7930 interoperable addresses: a chain and an address on it, in one binary value. The same values as the
 * Promise API.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Result from "effect/Result"
import type { Hex } from "viem"

import type * as InputError from "../InputError.ts"
import * as Root from "../InteropAddress.ts"

/**
 * An interoperable address on an EVM chain.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Evm = Root.Evm

/**
 * An interoperable address on a chain that is not EVM, as its raw bytes.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Other = Root.Other

/**
 * A decoded ERC-7930 interoperable address.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type InteropAddress = Root.InteropAddress

/**
 * What `InteropAddress.encode` takes.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Input = Root.Input

/**
 * The ERC-7930 bytes of a chain and an address; see `InteropAddress.encode` in the Promise API.
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encode: (input: Input) => Result.Result<Hex, InputError.InputError> = Root.encode

/**
 * The ERC-7930 bytes of a chain and an address, throwing when they cannot be encoded.
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encodeUnsafe: (input: Input) => Hex = Root.encodeUnsafe

/**
 * The chain and address ERC-7930 bytes encode; see `InteropAddress.decode` in the Promise API.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decode: (data: string) => Result.Result<InteropAddress, InputError.InputError> = Root.decode

/**
 * The chain and address ERC-7930 bytes encode, throwing when they are not an interoperable address.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decodeUnsafe: (data: string) => InteropAddress = Root.decodeUnsafe
