/**
 * ENS names: ENSIP-15 normalization and display, hashes, the DNS wire format, and reading a name's state wherever it lives.
 *
 * **Details**
 *
 * The pure helpers are the same values as in the Promise API: `x` returns a `Result`, `xUnsafe` throws.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type * as Result from "effect/Result"
import * as Stream from "effect/Stream"
import type { Hex } from "viem"

import type * as EnsforgeError from "../EnsforgeError.ts"
import type * as InputError from "../InputError.ts"
import * as reads from "../internal/name/get.ts"
import { changes } from "../internal/watch/name.ts"
import * as Root from "../Name.ts"
import type * as Records from "../Records.ts"
import { Ensforge } from "./Ensforge.ts"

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
 * One label of a name as ENSIP-15 reads it, from `Name.split`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Label = Root.Label

/**
 * A run of a name's characters as ENSIP-15 tokenizes it, from `Name.tokenize`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Token = Root.Token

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
 * The display form of a name under ENSIP-15; see `Name.beautify` in the Promise API.
 *
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const beautify: (name: string) => Result.Result<string, InputError.InputError> = Root.beautify

/**
 * The display form of a name under ENSIP-15, throwing when it cannot.
 *
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const beautifyUnsafe: (name: string) => string = Root.beautifyUnsafe

/**
 * Reads each label of a name under ENSIP-15; see `Name.split` in the Promise API.
 *
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const split: (name: string) => ReadonlyArray<Label> = Root.split

/**
 * Splits a name into ENSIP-15's tokens; see `Name.tokenize` in the Promise API.
 *
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const tokenize: (name: string) => ReadonlyArray<Token> = Root.tokenize

/**
 * Writes the characters a display should not show as they are as `{HEX}` code points; see `Name.escape` in the
 * Promise API.
 *
 * @stability stable
 * @category normalization
 * @since 1.3.0
 */
export const escape: (text: string) => string = Root.escape

/**
 * Checks whether a label of a name reads like an EVM, Bitcoin or Solana address; see `Name.looksLikeAddress` in the
 * Promise API.
 *
 * @stability stable
 * @category predicates
 * @since 1.3.0
 */
export const looksLikeAddress: (name: string) => boolean = Root.looksLikeAddress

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

/**
 * Where a name lives and how it is held.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Kind = Root.Kind

/**
 * A name's registration status.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Status = Root.Status

/**
 * Where a name outside ENS's registries lives.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Location = Root.Location

/**
 * The state of one name across ENSv1, ENSv2 and the L2 namespaces.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type State = Root.State

/**
 * Reads a name's state wherever it lives; see `Name.get` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = (options: Root.get.Parameters): Effect.Effect<State, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.get(ens, options))

/**
 * Finds where a name outside ENS's registries lives; see `Name.getLocation` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getLocation = (
  options: Root.getLocation.Parameters
): Effect.Effect<Location | null, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getLocation(ens, options))

/**
 * Reads the label ENSv2's LabelStore keeps for a labelhash; see `Name.getLabel` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getLabel = (
  options: Root.getLabel.Parameters
): Effect.Effect<string | null, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getLabel(ens, options))

/**
 * One change to a watched name; see `Name.Change` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Change<S extends Records.Selection = {}> = Root.Change<S>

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
  export type Field = Root.Change.Field
}

/**
 * Types of `Name.watch`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace watch {
  /**
   * Options for `Name.watch`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options<S extends Records.Selection = {}> extends Root.watch.Parameters<S> {
    /**
     * The time between polls, on transports that cannot subscribe.
     *
     * @default the client's `pollingInterval`
     */
    readonly pollingInterval?: Duration.Input | undefined
  }
}

/**
 * A name's state when the stream starts, then each change to it as blocks arrive.
 *
 * **Details**
 *
 * - It reads again only what the name's ENS events changed, as `Name.watch` in the Promise API does: the first
 *   element has nothing in `changed`, and each later one lists what changed.
 * - On a WebSocket or IPC transport it subscribes to new blocks; on others it polls on
 *   `Schedule.spaced(pollingInterval)`. Reads never overlap.
 * - When the chain reorganizes, it reads everything again at the new head.
 * - The first failed read fails the stream. Retry it with `Stream.retry`: the retried stream starts with the state
 *   again.
 *
 * **Example** (Waiting for a name's owner to change)
 *
 * ```ts
 * import { Ensforge, Name } from "@ensforge/sdk/effect"
 * import { Effect, Stream } from "effect"
 * import { mainnet } from "viem/chains"
 *
 * const program = Name.watch({ name: "nick.eth" }).pipe(
 *   Stream.filter((change) => change.changed.includes("owner")),
 *   Stream.runHead,
 *   Effect.provide(Ensforge.layer({ chain: mainnet }))
 * )
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const watch = <const S extends Records.Selection = {}>(
  options: watch.Options<S>
): Stream.Stream<Change<S>, EnsforgeError.EnsforgeError, Ensforge> =>
  // The records were read with the caller's selection, which `Records<S>` narrows to.
  Stream.unwrap(
    Effect.map(Ensforge, (ens) => changes(ens, options) as Stream.Stream<Change<S>, EnsforgeError.EnsforgeError>)
  )

/**
 * Transfers a name to another account, on ENSv1, ENSv2, or the L2 of a name in an L2 namespace; see `Name.transfer` in
 * the Promise API. The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const transfer: typeof Root.transfer = Root.transfer

/**
 * Sets the manager of an unwrapped ENSv1 name; see `Name.setManager` in the Promise API. The same write as there:
 * send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setManager: typeof Root.setManager = Root.setManager

/**
 * Reclaims an unwrapped `.eth` second-level name as its registrant; see `Name.reclaim` in the Promise API. The same
 * write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const reclaim: typeof Root.reclaim = Root.reclaim

/**
 * Sets the TTL of an ENSv1 name; see `Name.setTtl` in the Promise API. The same write as there: send it with
 * `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setTtl: typeof Root.setTtl = Root.setTtl
