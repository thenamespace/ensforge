/**
 * ENS names: ENSIP-15 normalization and display, hashes, the DNS wire format, and reading a name's state wherever it lives.
 *
 * **Details**
 *
 * The pure helpers come in pairs. `x` returns a `Result` and never throws; `xUnsafe` returns the value and throws the
 * same `InputError`. Both APIs export the same helper values.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"
import type { Address, Hex } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as EnsforgeError from "./EnsforgeError.ts"
import type * as Event from "./Event.ts"
import type * as IndexerError from "./IndexerError.ts"
import type * as InputError from "./InputError.ts"
import * as addressLike from "./internal/name/addressLike.ts"
import * as display from "./internal/name/display.ts"
import * as dns from "./internal/name/dns.ts"
import * as reads from "./internal/name/get.ts"
import * as internal from "./internal/name/normalize.ts"
import * as parsing from "./internal/name/parse.ts"
import { run, subscribe } from "./internal/run.ts"
import { changes } from "./internal/watch/name.ts"
import * as writes from "./internal/write/write.ts"
import type * as NameError from "./NameError.ts"
import type * as Records from "./Records.ts"
import type * as ResolverError from "./ResolverError.ts"
import type * as Write from "./Write.ts"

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
 * One label of a name as ENSIP-15 reads it, from `Name.split`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Label {
  /** The label as written. */
  readonly input: string
  /** Where the label starts in the name, as a string index. */
  readonly offset: number
  /** The normalized label; `null` when ENSIP-15 rejects it. An encoded label (`[<64 hex>]`) is its own form. */
  readonly normalized: string | null
  /**
   * ENSIP-15's script group of a valid label, such as `"ASCII"`, `"Latin"`, `"Greek"`, `"Han"` or `"Emoji"`. `null`
   * when ENSIP-15 rejects the label, and for an encoded label.
   */
  readonly script: string | null
  /** Whether the label holds an emoji. */
  readonly emoji: boolean
  /** Why ENSIP-15 rejects the label, such as `"illegal mixture: Cyrillic + Latin"`; `null` when it is valid. */
  readonly error: string | null
}

/**
 * A run of a name's characters as ENSIP-15 tokenizes it, from `Name.tokenize`.
 *
 * **Details**
 *
 * - `valid`: kept as written.
 * - `mapped`: replaced, such as an uppercase letter by its lowercase.
 * - `ignored`: dropped, such as a soft hyphen. `output` is `""`.
 * - `disallowed`: not allowed in a name, such as a space or a stray zero-width joiner. `output` is `null`.
 * - `emoji`: one emoji, zero-width joiners included. `output` drops its presentation selectors.
 * - `nfc`: characters Unicode composes, such as `e` and a combining acute accent.
 * - `stop`: the `.` between labels.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Token {
  readonly kind: "valid" | "mapped" | "ignored" | "disallowed" | "emoji" | "nfc" | "stop"
  /** The characters as written. */
  readonly input: string
  /** What normalization turns them into; `null` for a disallowed character. */
  readonly output: string | null
}

/**
 * Where a name lives and how it is held.
 *
 * **Details**
 *
 * - `available`: not registered on ENSv1 or ENSv2.
 * - `v1-unwrapped`, `v1-wrapped`: on ENSv1, without or with the NameWrapper.
 * - `v2-native`: registered on ENSv2.
 * - `v2-migrated`: moved from ENSv1 to ENSv2. The Graveyard holds its ENSv1 record.
 * - `v2-reserved`: reserved on ENSv2 without an ENSv1 owner.
 * - `offchain`: in no registry, but a parent's resolver serves it through a CCIP-Read gateway. ENS cannot tell whether
 *   the gateway holds the label.
 * - `wildcard`: in no registry, but a parent's on-chain ENSIP-10 resolver serves it.
 * - `l2`: in an L2 namespace's registry on another chain; `location` says which.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Kind =
  | "available"
  | "v1-unwrapped"
  | "v1-wrapped"
  | "v2-native"
  | "v2-migrated"
  | "v2-reserved"
  | "offchain"
  | "wildcard"
  | "l2"

/**
 * A name's registration status.
 *
 * **Details**
 *
 * - `grace`: a `.eth` second-level name after expiry, while its holder can still renew it.
 * - `expired`: the name can be registered again.
 * - `external`: an `offchain`, `wildcard` or `l2` name. Its parent's namespace manages it, so ENS cannot register it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Status = "available" | "registered" | "grace" | "expired" | "reserved" | "external"

/**
 * Where a name outside ENS's registries lives.
 *
 * **Details**
 *
 * - `l2`: in an L2 namespace (Basenames, Linea Names, Celonames, Durin, Namespace) on `chainId`.
 * - `offchain`: in an off-chain provider's database, served through its CCIP-Read gateway.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Location =
  | {
    readonly kind: "l2"
    /** The namespace family, as `Deployments.Profile.namespaces` names it. */
    readonly id: Deployments.NamespaceId
    /** The parent name the namespace hangs off, such as `base.eth`. */
    readonly parent: string
    /** The chain ID of the L2 that holds the name. */
    readonly chainId: number
    /** The registry on the L2 that holds the name; `null` when the L2 could not be reached. */
    readonly registry: Address | null
  }
  | {
    readonly kind: "offchain"
    /** The provider whose gateway serves the name; `null` when ensforge does not know it. */
    readonly provider: Deployments.OffchainProvider | null
    /** The ancestor whose resolver serves the name, such as `cb.id`. */
    readonly parent: string
  }

/**
 * The state of one name across ENSv1, ENSv2 and the L2 namespaces.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface State {
  /** The normalized name. */
  readonly name: string
  readonly kind: Kind
  /** The chain the name lives on: the L2's for an `l2` name, the ENS chain's otherwise. */
  readonly chainId: number
  /** The L2 namespace or off-chain provider that holds the name; `null` for names in ENS. */
  readonly location: Location | null
  /** The protocol that controls the name. */
  readonly protocol: "v1" | "v2" | "l2"
  readonly status: Status
  /**
   * Who controls the name: the ENSv2 token holder, or on ENSv1 the NameWrapper token holder, the `.eth` registrant or
   * the registry owner.
   */
  readonly owner: Address | null
  /** The ENSv1 registry owner of an unwrapped name, which the ENS app calls the manager. */
  readonly manager: Address | null
  /** The `.eth` registrar token holder of an unwrapped ENSv1 second-level name. */
  readonly registrant: Address | null
  /** The registry that holds the name: ENSv1's `ENSRegistry`, the ENSv2 parent registry, or the L2's registry. */
  readonly registry: Address | null
  /** The ENSv2 registry of the name's children. */
  readonly subregistry: Address | null
  /** The resolver set on the name itself, not inherited from an ancestor. */
  readonly resolver: Address | null
  /**
   * For a name without a resolver of its own, the resolver that serves it from an ancestor: a parent's wildcard or
   * off-chain resolver, or the ENSv1 resolver behind the ENSv1 bridge. `null` when the name has its own resolver or
   * nothing serves it.
   */
  readonly inheritedResolver: Address | null
  /** When the registration ends, in Unix seconds, grace excluded; `null` when it never expires. */
  readonly expiry: bigint | null
  /** When the grace period ends, in Unix seconds. */
  readonly gracePeriodEnd: bigint | null
  /**
   * When the name stops resolving, in Unix seconds: the earliest expiry among the name and the ancestors it depends
   * on. Every ENSv2 ancestor counts, since an ENSv2 registry answers nothing past an entry's expiry. Of an ENSv1
   * name's ancestors only the `.eth` second-level name counts: the other registry records outlive their parents. TLDs
   * never expire, and a namespace's ancestors on its L2 are not read. `null` when nothing in the chain expires or
   * nothing holds the name.
   */
  readonly resolvesUntil: bigint | null
  /** The ENSv2 registry token, which some role changes replace, or the NameWrapper or `.eth` registrar token. */
  readonly tokenId: bigint | null
  /** The ENSv2 resource ID, stable across token changes. */
  readonly resource: bigint | null
  /** The ENSv1 registry TTL, in seconds. */
  readonly ttl: bigint | null
  /** Whether the ENSv1 NameWrapper or an L2's NameWrapper holds the name. */
  readonly wrapped: boolean
  /** Whether the name moved from ENSv1 to ENSv2. */
  readonly migrated: boolean
  /**
   * Whether ENSv2 resolution reaches the name. An ENSv1 name is reachable when the resolver ENSv2 finds for it reads
   * ENSv1: the ENSv1 bridge or a DNS TLD resolver. It is `false` when ENSv2 answers from elsewhere, such as a parent
   * that migrated without the name: its ENSv1 records no longer resolve. It is always `true` for ENSv2 names and on
   * deployments without ENSv2.
   */
  readonly reachable: boolean
  /** Whether the name can be registered now. */
  readonly available: boolean
  /** Whether the name can be renewed now. */
  readonly renewable: boolean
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
 * The display form of a name under ENSIP-15: normalized, with emoji presentation restored.
 *
 * **Details**
 *
 * Show this form and key reads on `Name.normalize`'s: they hash the same. Beautifying puts back the emoji
 * presentation selectors normalization drops, and writes `ξ` as `Ξ` outside Greek labels. Encoded labels
 * (`[<64 hex>]`) are kept; the root is `""`. Fails with `InputError` (`InvalidName`) for a name ENSIP-15 rejects.
 *
 * **Example** (Showing a name)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.getOrThrow(Name.beautify("1\u20e3.ETH")) // => "1\ufe0f\u20e3.eth"
 * Result.getOrThrow(Name.beautify("ξ.eth")) // => "Ξ.eth"
 * Result.isFailure(Name.beautify("a..b")) // => true
 * ```
 *
 * @see beautifyUnsafe
 * @see normalize
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const beautify = (name: string): Result.Result<string, InputError.InputError> => internal.beautify(name)

/**
 * The display form of a name under ENSIP-15, throwing when it cannot.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidName`) for a name ENSIP-15 rejects.
 *
 * **Example** (Showing a name)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * Name.beautifyUnsafe("Nick.eth") // => "nick.eth"
 * ```
 *
 * @see beautify
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const beautifyUnsafe = (name: string): string => Result.getOrThrow(beautify(name))

/**
 * Reads each label of a name under ENSIP-15: its normal form, its script, and why it is rejected.
 *
 * **Details**
 *
 * It never fails: a label ENSIP-15 rejects has an `error` and the others are still read. Use the script to warn about
 * labels that look like another script's, and `error` to say what to fix. Encoded labels (`[<64 hex>]`) are valid,
 * with no script. The root has no labels.
 *
 * **Example** (Checking each label)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * const [label, tld] = Name.split("Nick.eth")
 *
 * label?.normalized // => "nick"
 * label?.script // => "ASCII"
 * tld?.offset // => 5
 * Name.split("раураl.eth")[0]?.error?.startsWith("illegal mixture") // => true
 * ```
 *
 * @see tokenize
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const split = (name: string): ReadonlyArray<Label> => display.split(name)

/**
 * Splits a name into ENSIP-15's tokens: what normalization keeps, maps, drops or rejects.
 *
 * **Details**
 *
 * It never fails, and the tokens' inputs spell the name as written. Encoded labels are text here: their brackets are
 * disallowed characters.
 *
 * **Example** (Cleaning a pasted name)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * // Drop what ENSIP-15 rejects or ignores, such as stray zero-width joiners; emoji keep theirs.
 * const clean = (text: string) =>
 *   Name.tokenize(text)
 *     .filter((token) => token.kind !== "disallowed" && token.kind !== "ignored")
 *     .map((token) => token.input)
 *     .join("")
 *
 * clean("nick\u200d.eth") // => "nick.eth"
 * Name.tokenize("A").map((token) => [token.kind, token.output]) // => [["mapped", "a"]]
 * ```
 *
 * @see split
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const tokenize = (name: string): ReadonlyArray<Token> => display.tokenize(name)

/**
 * Writes the characters a display should not show as they are, such as invisible ones, as `{HEX}` code points.
 *
 * **Details**
 *
 * Use it to show input ENSIP-15 rejects, so a reader sees what is wrong with it. Emoji are kept whole. A combining
 * mark at the start is shown on a dotted circle (`◌`).
 *
 * **Example** (Showing a hidden character)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * Name.escape("nick\u200b.eth") // => "nick{200B}.eth"
 * // A zero-width joiner inside an emoji stays.
 * Name.escape("\u{1F468}\u200d\u{1F4BB}.eth") // => "\u{1F468}\u200d\u{1F4BB}.eth"
 * ```
 *
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const escape = (text: string): string => display.escape(text)

/**
 * Checks whether a label of a name reads like an EVM, Bitcoin or Solana address, so the name could pass for one.
 *
 * **Details**
 *
 * - EVM: `0x` and at least 20 hex digits, so a shortened address counts too.
 * - Bitcoin: a bech32 `bc1` address, or a base58 one starting with `1` or `3` that could decode to 25 bytes.
 * - Solana: base58 that could decode to 32 bytes. ENS lowercases names, so any casing of the address counts.
 *
 * Warn before sending funds to such a name, or before showing it where an address is expected.
 *
 * **Example** (Spotting a spoof)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * Name.looksLikeAddress("0xd8da6bf26964af9d7eed9e03e53415d37aa96045.eth") // => true
 * Name.looksLikeAddress("9wzdxwbbmkg8ztbnmquxvqrayrzzdsgydlvl9zytawwm.eth") // => true
 * Name.looksLikeAddress("0xvitalik.eth") // => false
 * ```
 *
 * @stability stable
 * @category predicates
 * @since 1.3.0
 */
export const looksLikeAddress = (name: string): boolean => addressLike.looksLikeAddress(name)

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
 * Fails with `InputError` (`InvalidName`) for a truncated packet or bytes after the root label. The labels are not
 * normalized. A label that text cannot carry reads as `[labelhash]`, the hash of its bytes, as ENS's contracts read
 * it: one that contains a dot (it would read back as two labels), a bracket outside an encoded label, or bytes that
 * are not UTF-8.
 *
 * **Example** (Decoding a name)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.getOrThrow(Name.dnsDecode("0x046e69636b0365746800")) // => "nick.eth"
 * Result.isFailure(Name.dnsDecode("0x046e6963")) // => true
 * // A label holding a dot reads as its hash.
 * Result.getOrThrow(Name.dnsDecode("0x03612e620365746800")).length // => 70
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
 * - Throws `InputError` (`InvalidName`) for a truncated packet or bytes after the root label.
 * - A label that text cannot carry, such as one with a dot, reads as `[labelhash]`.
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

/**
 * Reads a name's state wherever it lives: ENSv1, ENSv2, an L2 namespace, or an off-chain gateway's parent.
 *
 * **Details**
 *
 * - The registry reads run in two batched rounds at one block. The status follows that block's timestamp.
 * - A name with no resolver of its own costs a few more reads: the resolver that serves it from an ancestor, and
 *   where that resolver says the name lives. No gateway is contacted.
 * - An L2 name is read on its L2 when the client reaches that chain, and keeps only its location when it does not.
 * - A client remembers where a name lives for a minute, except for reads at a block the caller chose.
 * - Fails with `InputError` (`InvalidName`) for an invalid name or the root.
 *
 * **Example** (Reading a name)
 *
 * ```ts
 * import { Ensforge, Name } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const state = await Name.get(ens, { name: "nick.eth" })
 * console.log(state.kind, state.owner, state.expiry)
 * ```
 *
 * @see getLocation
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = (ens: Ensforge.Ensforge, options: get.Options): Promise<State> =>
  run(reads.get(ens, options), options)

/**
 * Types of `Name.get`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace get {
  /**
   * What `Name.get` reads: the name, and the block to read it at.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & { readonly name: string }

  /**
   * Options for `Name.get`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Options = Parameters & {
    /** Aborts the read: it rejects with `signal.reason` and stops its RPC requests. */
    readonly signal?: AbortSignal | undefined
  }
}

/**
 * Finds where a name outside ENS's registries lives: the L2 namespace that holds it, or the off-chain provider that
 * serves it.
 *
 * **Details**
 *
 * - It returns `null` for names in ENS and for names nothing serves.
 * - The L2 namespaces come from the client's deployment (`Deployments.Profile.namespaces`). Durin and Namespace names
 *   cost a read on Ethereum and one on their L2.
 * - The location says where the name would live, not that it is registered there.
 *
 * **Example** (Finding the chain of a Basename)
 *
 * ```ts
 * import { Ensforge, Name } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const location = await Name.getLocation(ens, { name: "jesse.base.eth" })
 * if (location?.kind === "l2") console.log(location.id, location.chainId)
 * ```
 *
 * @see get
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getLocation = (ens: Ensforge.Ensforge, options: getLocation.Options): Promise<Location | null> =>
  run(reads.getLocation(ens, options), options)

/**
 * Types of `Name.getLocation`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getLocation {
  /**
   * What `Name.getLocation` reads: the name, and the block to read it at.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & { readonly name: string }

  /**
   * Options for `Name.getLocation`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Options = Parameters & {
    /** Aborts the read: it rejects with `signal.reason` and stops its RPC requests. */
    readonly signal?: AbortSignal | undefined
  }
}

/**
 * Reads the label ENSv2's LabelStore keeps for a labelhash, or `null` when it has none.
 *
 * **Details**
 *
 * ENSv2 registries record each label they register in the LabelStore, so a label known only by its hash can be
 * recovered. Fails with `InputError` (`InvalidArgument`) for a malformed labelhash, and with `ConfigError`
 * (`UnsupportedOnDeployment`) on a deployment without ENSv2.
 *
 * **Example** (Recovering a label)
 *
 * ```ts
 * import { Ensforge, Name } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const label = await Name.getLabel(ens, { labelhash: Name.labelhashUnsafe("nick") }) // "nick"
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getLabel = (ens: Ensforge.Ensforge, options: getLabel.Options): Promise<string | null> =>
  run(reads.getLabel(ens, options), options)

/**
 * Types of `Name.getLabel`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getLabel {
  /**
   * What `Name.getLabel` reads: the labelhash, and the block to read it at.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & { readonly labelhash: Hex }

  /**
   * Options for `Name.getLabel`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Options = Parameters & {
    /** Aborts the read: it rejects with `signal.reason` and stops its RPC requests. */
    readonly signal?: AbortSignal | undefined
  }
}

/**
 * One change to a watched name: its state, records and primary name as of `blockNumber`, what changed since the
 * previous change, and the ENS events that changed it.
 *
 * **Details**
 *
 * - A watch first emits the state when it starts, with nothing in `changed` and no `events`.
 * - `changed` lists the `State` fields whose value changed, and `records`, `primaryName` and `permissions`. A change
 *   lists at least one.
 * - `permissions` means the events changed who may do what: ENSv2 roles, NameWrapper fuses, or approvals. Nothing is
 *   read for it: read `Permission.get` or `Role.get` again for the accounts you show.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Change<S extends Records.Selection = {}> {
  /** The normalized name. */
  readonly name: string
  /** The block the change was read at. */
  readonly blockNumber: bigint
  /** What changed since the previous change; empty in the first. */
  readonly changed: ReadonlyArray<Change.Field>
  readonly state: State
  /** The records the watch reads, selected as `Records.get` selects them; `null` when it reads none. */
  readonly records: Records.Records<S> | null
  /**
   * Whether the name is its owner's primary name on Ethereum, checked to resolve back; `null` when the watch does not
   * check it or the name has no owner.
   */
  readonly primaryName: boolean | null
  /** The ENS events since the previous change: the name's, and its owner's reverse records when the watch checks them. */
  readonly events: ReadonlyArray<Event.Event>
}

/**
 * Types of `Name.Change`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace Change {
  /**
   * What a change can list as changed: a field of `State`, the watched records, the primary name, or permissions.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Field = keyof State | "records" | "primaryName" | "permissions"
}

/**
 * Calls `onChange` with a name's state now, then with each change to it as blocks arrive, and returns the function that
 * stops watching.
 *
 * **Details**
 *
 * - It follows the name's ENS events, as `Event.watch` does, and reads again only what they changed: the state for
 *   registry, registrar, wrapper and permission events, the `records` you select for record events and resolver
 *   changes, and the primary name for owner changes, record events and the owner's reverse records. A new resolver's
 *   events are followed from the next block.
 * - Passing the expiry or the end of the grace period changes `status` without an event: the state is read again at
 *   the first block past it.
 * - On a WebSocket or IPC transport it subscribes to new blocks (`eth_subscribe`); on others it polls the latest block
 *   every `pollingInterval`. Reads never overlap: blocks that arrive during one are read together after it.
 * - When the chain reorganizes, it reads everything again at the new head and reports what differs, without the
 *   dropped blocks' events.
 * - A failed read goes to `onError`, and the same blocks are read again after `pollingInterval`. An invalid name, or
 *   an error `onChange` throws, stops the watch and goes to `onError`.
 *
 * **Gotchas**
 *
 * - Only the ENS chain is watched. Records an off-chain gateway or an L2 serves, and records inherited from an
 *   ancestor's resolver, change without an event here, so they are read again only with other changes.
 * - It follows only the registry that holds the name. When an ancestor expires, or detaches the registry the name is
 *   in, the watch does not notice until the name's own events or a new `Name.get`.
 *
 * **Example** (Showing a name's owner and URL as they change)
 *
 * ```ts
 * import { Ensforge, Name } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const unwatch = Name.watch(ens, {
 *   name: "nick.eth",
 *   records: { texts: ["url"] },
 *   onChange: (change) => console.log(change.changed, change.state.owner, change.records?.texts.url),
 *   onError: (error) => console.error(error.message)
 * })
 * unwatch()
 * ```
 *
 * @see get
 * @see Event.watch for the events alone
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const watch = <const S extends Records.Selection = {}>(
  ens: Ensforge.Ensforge,
  options: watch.Options<S>
): () => void => {
  const onError = (error: unknown) => options.onError?.(error as EnsforgeError.EnsforgeError)
  const stream = changes(ens, {
    name: options.name,
    records: options.records,
    primaryName: options.primaryName,
    pollingInterval: options.pollingInterval === undefined ? undefined : Duration.millis(options.pollingInterval),
    onPollError: (error) => Effect.sync(() => onError(error))
  })

  // The records were read with the caller's selection, which `Records<S>` narrows to.
  return subscribe(stream, { onItem: (change) => options.onChange(change as Change<S>), onError })
}

/**
 * Types of `Name.watch`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace watch {
  /**
   * What `Name.watch` watches: the name, and what to read besides its state.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters<S extends Records.Selection = {}> {
    readonly name: string
    /** Records to read and watch, selected as `Records.get` selects them. */
    readonly records?: S | undefined
    /** Also watch whether the name is its owner's primary name on Ethereum. */
    readonly primaryName?: boolean | undefined
  }

  /**
   * Options for `Name.watch`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options<S extends Records.Selection = {}> extends Parameters<S> {
    /**
     * Milliseconds between polls, on transports that cannot subscribe.
     *
     * @default the client's `pollingInterval`
     */
    readonly pollingInterval?: number | undefined
    /** Called with the state when the watch starts, then with each change. */
    readonly onChange: (change: Change<S>) => void
    /** Called with each failure. Without it, failures are dropped. */
    readonly onError?: ((error: EnsforgeError.EnsforgeError) => void) | undefined
  }
}

/**
 * Types of `Name.transfer`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace transfer {
  /**
   * What `Name.transfer` moves, and how.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /** The recipient: an address, or a name whose ETH address receives it. Surrounding whitespace is ignored. */
    readonly to: string
    /**
     * What moves on an unwrapped `.eth` second-level name: `"owner"` moves the registrar token and points the manager
     * at `to` too; `"registrant"` moves the registrar token only, and the manager stays.
     *
     * @default "owner"
     */
    readonly role?: "owner" | "registrant" | undefined
    /**
     * ENSv2: `"auto"` sends a safe transfer when the registry allows one and `unsafeTransfer` otherwise, with
     * `TRANSFER_UNSAFE`; `false` refuses instead; `true` always sends `unsafeTransfer`.
     *
     * @default "auto"
     */
    readonly unsafe?: boolean | "auto" | undefined
    /**
     * ENSv2: roles other accounts hold on the name. `"keep"` leaves them, with `ROLES_RETAINED`; `"revoke"` revokes
     * what the sender may revoke first, which needs an indexer to find the holders.
     *
     * @default "keep"
     */
    readonly delegates?: "keep" | "revoke" | undefined
    /** Writes `to` as the name's ETH address on its resolver first, while the sender still controls the records. */
    readonly setEthAddress?: boolean | undefined
    /**
     * ENSv2: the sender's roles on the name's PermissionedResolver. `"keep"` leaves them, with
     * `RECORD_CONTROL_RETAINED`; `"handover"` grants them to `to` and revokes the sender's, only for a resolver that
     * serves this name alone.
     *
     * @default "keep"
     */
    readonly records?: "keep" | "handover" | undefined
  }

  /**
   * What planning `Name.transfer` fails with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | InputError.InputError
    | NameError.NameError
    | AuthorizationError.AuthorizationError
    | ConfigError.ConfigError
    | IndexerError.IndexerError
    | ResolverError.ResolverError
}

/**
 * Transfers a name to another account, on ENSv1, ENSv2, or the L2 of a name in an L2 namespace.
 *
 * **Details**
 *
 * - ENSv1: a wrapped name moves its NameWrapper token, a `.eth` second-level name its registrar token (with the
 *   manager unless `role: "registrant"`), and a subname its registry record.
 * - ENSv2: a safe transfer needs an emancipated registry and the holder as the only holder of the name's roles. Else
 *   `unsafe: "auto"` sends `unsafeTransfer` with `TRANSFER_UNSAFE`, and `unsafe: false` fails with `NameError`
 *   (`RegistryNotEmancipated`) or `AuthorizationError` (`TransferDisallowed`).
 * - A token regenerated by a role change, including the revocations of `delegates: "revoke"`, never passes the
 *   registry's safe-transfer check, so `"auto"` sends it unsafely.
 * - `delegates: "revoke"` fails with `ConfigError` (`IndexerNotConfigured`) on a client without an indexer, and with
 *   `IndexerError` (`IndexerBehind`) when the holders the indexer lists do not account for the roles on chain.
 * - `records: "handover"` fails with `InputError` (`InvalidArgument`) when the sender holds no roles on the name's
 *   PermissionedResolver, or when the resolver may serve other names.
 * - `setEthAddress` that the sender cannot write warns `ETH_ADDRESS_NOT_SET`; the transfer still goes ahead.
 * - `to` that is the zero address, the current holder, or a name without an ETH address fails with `InputError`.
 * - Basenames and Linea names move on their L2, as their ENSv1 forks do. Celonames, Durin and Namespace names move
 *   their registry's ERC-721 token on their L2, sent by its holder, an operator or its approved address. `unsafe`,
 *   `delegates: "revoke"` and `records: "handover"` fail on every L2 with `ConfigError` (`UnsupportedOnDeployment`).
 *
 * **Gotchas**
 *
 * - Without an indexer, `records: "handover"` cannot see names that point at the resolver without records of their
 *   own; the plan warns `RESOLVER_SHARING_UNCHECKED`, and those names would be handed over too.
 * - An ENSv2 subname's owner changes only through a transfer: `Subname.update` cannot set it.
 *
 * **Example** (Planning a transfer)
 *
 * ```ts import.meta.vitest
 * import { Name, Write } from "@ensforge/sdk"
 *
 * const write = Name.transfer({ name: "alice.eth", to: "0x000000000000000000000000000000000000dEaD" })
 *
 * write.operation // => "Name.transfer"
 * Write.isWrite(write) // => true
 * ```
 *
 * **Example** (Revoking delegates and handing over the records)
 *
 * ```ts
 * import { Ensforge, IndexerBigname, Name, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient, indexer: IndexerBigname.make() })
 * await Write.send(ens, Name.transfer({ name: "alice.eth", to: "bob.eth", delegates: "revoke", records: "handover" }))
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const transfer = (options: transfer.Options): Write.Write<void, transfer.ErrorType> =>
  writes.lazy(
    "Name.transfer",
    options,
    () => import("./internal/name/transferPlan.ts").then((planner) => planner.transfer(options))
  ) as Write.Write<void, transfer.ErrorType>

/**
 * Types of `Name.setManager`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace setManager {
  /**
   * What `Name.setManager` changes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /** The new manager: the ENSv1 registry owner of the name. */
    readonly manager: string
  }

  /**
   * What planning `Name.setManager`, `Name.reclaim` and `Name.setTtl` fail with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | InputError.InputError
    | NameError.NameError
    | AuthorizationError.AuthorizationError
    | ConfigError.ConfigError
}

/**
 * Sets the manager of an unwrapped ENSv1 name: the account its registry record names, which sets its resolver, TTL
 * and subnames.
 *
 * **Details**
 *
 * - A `.eth` second-level name's registrant reclaims it for the manager on the registrar. A manager that is not the
 *   registrant hands the registry record on directly.
 * - ENSv2 names have no manager, and the NameWrapper manages wrapped names: both fail with `NameError`
 *   (`UnsupportedProtocol`).
 * - An account that may do neither fails with `AuthorizationError` before anything is signed.
 * - The zero address fails with `InputError` (`InvalidAddress`) for a subname: its manager is its owner.
 *
 * **Example** (Planning a manager change)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * const write = Name.setManager({ name: "alice.eth", manager: "0x000000000000000000000000000000000000dEaD" })
 *
 * write.operation // => "Name.setManager"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setManager = (options: setManager.Options): Write.Write<void, setManager.ErrorType> =>
  writes.lazy(
    "Name.setManager",
    options,
    () => import("./internal/name/managerPlans.ts").then((planner) => planner.setManager(options))
  ) as Write.Write<void, setManager.ErrorType>

/**
 * Types of `Name.reclaim`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace reclaim {
  /**
   * What `Name.reclaim` changes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /** The new manager; the sender when unset. */
    readonly owner?: string | undefined
  }
}

/**
 * Reclaims an unwrapped `.eth` second-level name as its registrant: points its ENSv1 registry record at `owner`.
 *
 * **Details**
 *
 * - Use it after receiving a registrar token without its registry record, or to take the name back from a manager.
 * - Any other name fails with `NameError` (`UnsupportedProtocol`): only the `.eth` registrar has registrants.
 *
 * **Example** (Planning a reclaim)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * Name.reclaim({ name: "alice.eth" }).operation // => "Name.reclaim"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const reclaim = (options: reclaim.Options): Write.Write<void, setManager.ErrorType> =>
  writes.lazy(
    "Name.reclaim",
    options,
    () => import("./internal/name/managerPlans.ts").then((planner) => planner.reclaim(options))
  ) as Write.Write<void, setManager.ErrorType>

/**
 * Types of `Name.setTtl`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace setTtl {
  /**
   * What `Name.setTtl` changes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /** How long resolvers may cache the name's records, in seconds. */
    readonly ttl: bigint
  }
}

/**
 * Sets the TTL of an ENSv1 name, in its registry record or through the NameWrapper.
 *
 * **Details**
 *
 * - A Basenames or Linea name is changed in its L2's registry, and the plan runs on that chain.
 * - ENSv2 names have no TTL: they fail with `NameError` (`UnsupportedProtocol`).
 * - A TTL below 0 or above 2^64 - 1 fails with `InputError` (`InvalidArgument`).
 * - A wrapped name whose owner burned `cannotSetTtl` fails with `AuthorizationError` (`FuseBurned`).
 *
 * **Example** (Planning a TTL change)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 *
 * Name.setTtl({ name: "alice.eth", ttl: BigInt(3600) }).operation // => "Name.setTtl"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setTtl = (options: setTtl.Options): Write.Write<void, setManager.ErrorType> =>
  writes.lazy(
    "Name.setTtl",
    options,
    () => import("./internal/name/managerPlans.ts").then((planner) => planner.setTtl(options))
  ) as Write.Write<void, setManager.ErrorType>
