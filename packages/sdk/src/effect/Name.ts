/**
 * ENS names: ENSIP-15 normalization, hashes, the DNS wire format, and reading a name's state wherever it lives.
 *
 * **Details**
 *
 * The pure helpers are the same values as in the Promise API: `x` returns a `Result`, `xUnsafe` throws.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Result from "effect/Result"
import type { Hex } from "viem"

import type * as InputError from "../InputError.ts"
import * as Root from "../Name.ts"

/**
 * A name in ENSIP-15 normal form, checked by decoding; see `Name.Normalized` in the Promise API.
 *
 * @stability stable
 * @category schemas
 * @since 1.3.0
 */
export const Normalized: typeof Root.Normalized = Root.Normalized

/**
 * A name in ENSIP-15 normal form.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Normalized = Root.Normalized

/**
 * A name split into its labels.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Parsed = Root.Parsed

/**
 * Normalizes a name under ENSIP-15; see `Name.normalize` in the Promise API.
 *
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const normalize: (name: string) => Result.Result<Normalized, InputError.InputError> = Root.normalize

/**
 * Normalizes a name under ENSIP-15, throwing when it cannot.
 *
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const normalizeUnsafe: (name: string) => Normalized = Root.normalizeUnsafe

/**
 * Checks whether a name normalizes under ENSIP-15.
 *
 * @stability stable
 * @category predicates
 * @since 1.3.0
 */
export const isValid: (name: string) => boolean = Root.isValid

/**
 * The namehash (ENSIP-1) of a name, after normalizing it.
 *
 * @stability stable
 * @category hashing
 * @since 1.3.0
 */
export const namehash: (name: string) => Result.Result<Hex, InputError.InputError> = Root.namehash

/**
 * The namehash (ENSIP-1) of a name, throwing when it cannot.
 *
 * @stability stable
 * @category hashing
 * @since 1.3.0
 */
export const namehashUnsafe: (name: string) => Hex = Root.namehashUnsafe

/**
 * The labelhash of one label, after normalizing it.
 *
 * @stability stable
 * @category hashing
 * @since 1.3.0
 */
export const labelhash: (label: string) => Result.Result<Hex, InputError.InputError> = Root.labelhash

/**
 * The labelhash of one label, throwing when it cannot.
 *
 * @stability stable
 * @category hashing
 * @since 1.3.0
 */
export const labelhashUnsafe: (label: string) => Hex = Root.labelhashUnsafe

/**
 * The label a labelhash stands for when the label itself is unknown: `[<64 lowercase hex>]`.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromLabelhash: (hash: Hex) => string = Root.fromLabelhash

/**
 * The DNS wire format (RFC 1035) of a name, after normalizing it.
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const dnsEncode: (name: string) => Result.Result<Hex, InputError.InputError> = Root.dnsEncode

/**
 * The DNS wire format (RFC 1035) of a name, throwing when it cannot.
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const dnsEncodeUnsafe: (name: string) => Hex = Root.dnsEncodeUnsafe

/**
 * The name a DNS wire-format packet holds, labels as written.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const dnsDecode: (data: Hex) => Result.Result<string, InputError.InputError> = Root.dnsDecode

/**
 * The name a DNS wire-format packet holds, throwing when the packet is malformed.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const dnsDecodeUnsafe: (data: Hex) => string = Root.dnsDecodeUnsafe

/**
 * Splits a name into its labels, after normalizing it.
 *
 * @stability stable
 * @category parsing
 * @since 1.3.0
 */
export const parse: (name: string) => Result.Result<Parsed, InputError.InputError> = Root.parse

/**
 * Splits a name into its labels, throwing when it cannot.
 *
 * @stability stable
 * @category parsing
 * @since 1.3.0
 */
export const parseUnsafe: (name: string) => Parsed = Root.parseUnsafe

/**
 * The ERC-721 token ID of a name in the ENSv1 `.eth` registrar.
 *
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const toTokenId: (name: string) => Result.Result<bigint, InputError.InputError> = Root.toTokenId

/**
 * The ERC-721 token ID of a name in the ENSv1 `.eth` registrar, throwing when the name is invalid.
 *
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const toTokenIdUnsafe: (name: string) => bigint = Root.toTokenIdUnsafe
