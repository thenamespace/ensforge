/**
 * ENS names: ENSIP-15 normalization, hashes, the DNS wire format, and reading a name's state wherever it lives.
 *
 * **Details**
 *
 * The pure helpers come in pairs. `x` returns a `Result` and never throws; `xUnsafe` returns the value and throws the
 * same `InputError`. Both APIs export the same helper values.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"
import type { Hex } from "viem"

import type * as InputError from "./InputError.ts"
import * as dns from "./internal/name/dns.ts"
import * as internal from "./internal/name/normalize.ts"
import * as parsing from "./internal/name/parse.ts"

/**
 * A name in ENSIP-15 normal form, checked by decoding: `Schema.decodeUnknownSync(Name.Normalized)("nick.eth")`.
 *
 * **Details**
 *
 * Encoded labels (`[<labelhash>]`) count as normalized. The brand is `"ens/NormalizedName"`, as in 1.2, so values
 * checked by either version agree.
 *
 * **Example** (Checking a name)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { Schema } from "effect"
 *
 * Schema.is(Name.Normalized)("nick.eth") // => true
 * Schema.is(Name.Normalized)("Nick.eth") // => false
 * ```
 *
 * @stability stable
 * @category schemas
 * @since 1.3.0
 */
export const Normalized = Schema.String.pipe(
  Schema.check(
    Schema.makeFilter<string>((value) =>
      Result.match(internal.normalize(value), {
        onSuccess: (normalized) => normalized === value || "Expected an ENSIP-15 normalized ENS name",
        onFailure: () => "Expected a valid ENS name"
      })
    )
  ),
  Schema.brand("ens/NormalizedName")
)

/**
 * A name in ENSIP-15 normal form.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Normalized = typeof Normalized.Type

/**
 * A name split into its labels.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Parsed {
  /** The normalized labels, leftmost first; none for the root. */
  readonly labels: ReadonlyArray<string>
  /** The first label; `""` for the root. */
  readonly label: string
  /** The last label; `""` for the root. */
  readonly tld: string
  /** The name without its first label; `null` for a TLD and the root. */
  readonly parent: string | null
  /** Whether the name has two labels, such as `nick.eth`. */
  readonly is2ld: boolean
  /** Whether the name has more than two labels, such as `pay.nick.eth`. */
  readonly isSubname: boolean
}

/**
 * Normalizes a name under ENSIP-15.
 *
 * **Details**
 *
 * Encoded labels (`[<64 hex>]`) are kept as they are; the root is `""`. Fails with `InputError` (`InvalidName`) for a
 * name ENSIP-15 rejects.
 *
 * **Example** (Normalizing)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.getOrThrow(Name.normalize("Nick.ETH")) // => "nick.eth"
 * Result.isFailure(Name.normalize("a..b")) // => true
 * ```
 *
 * @see normalizeUnsafe
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const normalize = (name: string): Result.Result<Normalized, InputError.InputError> =>
  // `normalize` returns ENSIP-15 normal form, which is what the brand states.
  internal.normalize(name) as Result.Result<Normalized, InputError.InputError>

/**
 * Normalizes a name under ENSIP-15, throwing when it cannot.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidName`) for a name ENSIP-15 rejects.
 *
 * **Example** (Normalizing)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * Name.normalizeUnsafe("Nick.ETH") // => "nick.eth"
 * ```
 *
 * @see normalize
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const normalizeUnsafe = (name: string): Normalized => Result.getOrThrow(normalize(name))

/**
 * Checks whether a name normalizes under ENSIP-15.
 *
 * **Example** (Checking names)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * Name.isValid("nick.eth") // => true
 * Name.isValid("a..b") // => false
 * ```
 *
 * @stability stable
 * @category predicates
 * @since 1.3.0
 */
export const isValid = (name: string): boolean => Result.isSuccess(internal.normalize(name))

/**
 * The namehash (ENSIP-1) of a name, after normalizing it.
 *
 * **Example** (Hashing a name)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.getOrThrow(Name.namehash("eth")) // => "0x93cdeb708b7545dc668eb9280176169d1c33cfd8ed6f04690a0bcc88a93fc4ae"
 * ```
 *
 * @see namehashUnsafe
 * @stability stable
 * @category hashing
 * @since 1.3.0
 */
export const namehash = (name: string): Result.Result<Hex, InputError.InputError> => internal.namehash(name)

/**
 * The namehash (ENSIP-1) of a name, after normalizing it, throwing when it cannot.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidName`) for a name ENSIP-15 rejects.
 *
 * **Example** (Hashing a name)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * Name.namehashUnsafe("") // => "0x0000000000000000000000000000000000000000000000000000000000000000"
 * ```
 *
 * @see namehash
 * @stability stable
 * @category hashing
 * @since 1.3.0
 */
export const namehashUnsafe = (name: string): Hex => Result.getOrThrow(namehash(name))

/**
 * The labelhash of one label, after normalizing it.
 *
 * **Details**
 *
 * An encoded label (`[<64 hex>]`) is its own hash. Fails with `InputError` (`InvalidName`) for an empty label, one
 * with a dot, or one ENSIP-15 rejects.
 *
 * **Example** (Hashing a label)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.getOrThrow(Name.labelhash("eth")) // => "0x4f5b812789fc606be1b3b16908db13fc7a9adf7ca72641f84d75b47069d3d7f0"
 * Result.isFailure(Name.labelhash("nick.eth")) // => true
 * ```
 *
 * @see labelhashUnsafe
 * @stability stable
 * @category hashing
 * @since 1.3.0
 */
export const labelhash = (label: string): Result.Result<Hex, InputError.InputError> => internal.labelhash(label)

/**
 * The labelhash of one label, after normalizing it, throwing when it cannot.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidName`) for an empty label, one with a dot, or one ENSIP-15 rejects.
 *
 * **Example** (Hashing a label)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * Name.labelhashUnsafe("ETH") // => "0x4f5b812789fc606be1b3b16908db13fc7a9adf7ca72641f84d75b47069d3d7f0"
 * ```
 *
 * @see labelhash
 * @stability stable
 * @category hashing
 * @since 1.3.0
 */
export const labelhashUnsafe = (label: string): Hex => Result.getOrThrow(labelhash(label))

/**
 * The label a labelhash stands for when the label itself is unknown: `[<64 lowercase hex>]`.
 *
 * **Details**
 *
 * Every hash has one; names written with it normalize, hash and DNS-encode like any other.
 *
 * **Example** (Encoding a label)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * const hash = Name.labelhashUnsafe("eth")
 *
 * Name.fromLabelhash(hash) // => "[4f5b812789fc606be1b3b16908db13fc7a9adf7ca72641f84d75b47069d3d7f0]"
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromLabelhash = (hash: Hex): string => `[${Str.toLowerCase(Str.slice(2)(hash))}]`

/**
 * The DNS wire format (RFC 1035) of a name, after normalizing it, as the ENS contracts take names.
 *
 * **Details**
 *
 * A label over 255 bytes is encoded by its hash, as the contracts expect.
 *
 * **Example** (Encoding a name)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.getOrThrow(Name.dnsEncode("nick.eth")) // => "0x046e69636b0365746800"
 * ```
 *
 * @see dnsEncodeUnsafe
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const dnsEncode = (name: string): Result.Result<Hex, InputError.InputError> => dns.dnsEncode(name)

/**
 * The DNS wire format (RFC 1035) of a name, after normalizing it, throwing when it cannot.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidName`) for a name ENSIP-15 rejects.
 *
 * **Example** (Encoding a name)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * Name.dnsEncodeUnsafe("eth") // => "0x0365746800"
 * ```
 *
 * @see dnsEncode
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const dnsEncodeUnsafe = (name: string): Hex => Result.getOrThrow(dnsEncode(name))

/**
 * The name a DNS wire-format packet holds, labels as written.
 *
 * **Details**
 *
 * Fails with `InputError` (`InvalidName`) for a truncated packet, bytes after the root label, or a label that
 * contains a dot. The labels are not normalized.
 *
 * **Example** (Decoding a name)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.getOrThrow(Name.dnsDecode("0x046e69636b0365746800")) // => "nick.eth"
 * Result.isFailure(Name.dnsDecode("0x046e6963")) // => true
 * ```
 *
 * @see dnsDecodeUnsafe
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const dnsDecode = (data: Hex): Result.Result<string, InputError.InputError> => dns.dnsDecode(data)

/**
 * The name a DNS wire-format packet holds, throwing when the packet is malformed.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidName`) for a truncated packet, bytes after the root label, or a label with a dot.
 *
 * **Example** (Decoding a name)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * Name.dnsDecodeUnsafe("0x00") // => ""
 * ```
 *
 * @see dnsDecode
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const dnsDecodeUnsafe = (data: Hex): string => Result.getOrThrow(dnsDecode(data))

/**
 * Splits a name into its labels, after normalizing it.
 *
 * **Example** (Parsing a subname)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * const parsed = Result.getOrThrow(Name.parse("Pay.Nick.eth"))
 *
 * parsed.label // => "pay"
 * parsed.parent // => "nick.eth"
 * parsed.isSubname // => true
 * ```
 *
 * @see parseUnsafe
 * @stability stable
 * @category parsing
 * @since 1.3.0
 */
export const parse = (name: string): Result.Result<Parsed, InputError.InputError> => parsing.parse(name)

/**
 * Splits a name into its labels, after normalizing it, throwing when it cannot.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidName`) for a name ENSIP-15 rejects.
 *
 * **Example** (Finding the parent)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * Name.parseUnsafe("pay.nick.eth").parent // => "nick.eth"
 * Name.parseUnsafe("eth").parent // => null
 * ```
 *
 * @see parse
 * @stability stable
 * @category parsing
 * @since 1.3.0
 */
export const parseUnsafe = (name: string): Parsed => Result.getOrThrow(parse(name))

/**
 * The ERC-721 token ID of a name in the ENSv1 `.eth` registrar: the labelhash of its first label, as a number.
 *
 * **Gotchas**
 *
 * - It is the registrar's ID only for `.eth` second-level names. The NameWrapper and ENSv2 registries number tokens
 *   their own way; `Name.get` reports the ID each one uses.
 *
 * **Example** (A registrar token)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.getOrThrow(Name.toTokenId("eth")) === BigInt(Name.labelhashUnsafe("eth")) // => true
 * ```
 *
 * @see toTokenIdUnsafe
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const toTokenId = (name: string): Result.Result<bigint, InputError.InputError> => parsing.toTokenId(name)

/**
 * The ERC-721 token ID of a name in the ENSv1 `.eth` registrar, throwing when the name is invalid.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidName`) for a name ENSIP-15 rejects, and for the root.
 *
 * **Example** (A registrar token)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * typeof Name.toTokenIdUnsafe("nick.eth") // => "bigint"
 * ```
 *
 * @see toTokenId
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const toTokenIdUnsafe = (name: string): bigint => Result.getOrThrow(toTokenId(name))
