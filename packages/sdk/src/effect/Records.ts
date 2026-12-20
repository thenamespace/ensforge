/**
 * ENS records: addresses, texts, content hashes, ABIs and the other resolver profiles, read wherever a name lives.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import type * as CoinType from "../CoinType.ts"
import type * as ContentHash from "../ContentHash.ts"
import type * as EnsforgeError from "../EnsforgeError.ts"
import * as reads from "../internal/records/get.ts"
import * as Root from "../Records.ts"
import type * as Write from "../Write.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * Which records `Records.get` reads.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Selection = Root.Selection

/**
 * A decoded ABI record (ENSIP-4).
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type AbiRecord = Root.AbiRecord

/**
 * The records `Records.get` read, narrowed to the selection.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Records<S extends Selection = Selection> = Root.Records<S>

/**
 * What every record read takes: the name, the block, the CCIP-Read gateways, and `strict`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ReadParameters = Root.ReadParameters

/**
 * Records to write; `null` deletes a record.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Changes = Root.Changes

/**
 * Writes records of a name in one transaction; see `Records.set` in the Promise API. Send it with `Write.send`.
 *
 * **Example** (Updating a profile)
 *
 * ```ts import.meta.vitest
 * import { Records } from "@ensforge/sdk/effect"
 *
 * const write = Records.set({ name: "nick.eth", texts: { url: "https://nick.eth.limo" } })
 *
 * write.operation // => "Records.set"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const set: (options: Root.set.Options) => Write.Write<void, Root.set.ErrorType> = Root.set

/**
 * Reads a selection of records of a name in one request; see `Records.get` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = <const S extends Selection>(
  options: ReadParameters & S
): Effect.Effect<Records<S>, EnsforgeError.EnsforgeError, Ensforge> =>
  // The implementation is untyped in the selection; `Records` narrows it.
  Effect.flatMap(Ensforge, (ens) => reads.get(ens, options)) as Effect.Effect<
    Records<S>,
    EnsforgeError.EnsforgeError,
    Ensforge
  >

/**
 * Reads one address record of a name; see `Records.getAddress` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getAddress: {
  <const C extends CoinType.Input | undefined = undefined>(
    options: Root.getAddress.Parameters<C> & { readonly strict: true }
  ): Effect.Effect<Root.getAddress.Value<C>, EnsforgeError.EnsforgeError, Ensforge>
  <const C extends CoinType.Input | undefined = undefined>(
    options: Root.getAddress.Parameters<C>
  ): Effect.Effect<Root.getAddress.Value<C> | null, EnsforgeError.EnsforgeError, Ensforge>
} = (options: Root.getAddress.Parameters) => Effect.flatMap(Ensforge, (ens) => reads.getAddress(ens, options)) as never

/**
 * Reads one text record of a name; see `Records.getText` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getText: {
  (
    options: Root.getText.Parameters & { readonly strict: true }
  ): Effect.Effect<string, EnsforgeError.EnsforgeError, Ensforge>
  (options: Root.getText.Parameters): Effect.Effect<string | null, EnsforgeError.EnsforgeError, Ensforge>
} = (options: Root.getText.Parameters) => Effect.flatMap(Ensforge, (ens) => reads.getText(ens, options)) as never

/**
 * Reads the content hash of a name; see `Records.getContentHash` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getContentHash: {
  (
    options: ReadParameters & { readonly strict: true }
  ): Effect.Effect<ContentHash.Decoded, EnsforgeError.EnsforgeError, Ensforge>
  (options: ReadParameters): Effect.Effect<ContentHash.Decoded | null, EnsforgeError.EnsforgeError, Ensforge>
} = (options: ReadParameters) => Effect.flatMap(Ensforge, (ens) => reads.getContentHash(ens, options)) as never

/**
 * Reads the avatar of a name as a URL a browser loads; see `Records.getAvatar` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getAvatar: {
  (
    options: Root.getAvatar.Parameters & { readonly strict: true }
  ): Effect.Effect<string, EnsforgeError.EnsforgeError, Ensforge>
  (options: Root.getAvatar.Parameters): Effect.Effect<string | null, EnsforgeError.EnsforgeError, Ensforge>
} = (options: Root.getAvatar.Parameters) => Effect.flatMap(Ensforge, (ens) => reads.getAvatar(ens, options)) as never

/**
 * Reads the header image of a name as a URL a browser loads; see `Records.getHeader` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getHeader: {
  (
    options: Root.getHeader.Parameters & { readonly strict: true }
  ): Effect.Effect<string, EnsforgeError.EnsforgeError, Ensforge>
  (options: Root.getHeader.Parameters): Effect.Effect<string | null, EnsforgeError.EnsforgeError, Ensforge>
} = (options: Root.getHeader.Parameters) => Effect.flatMap(Ensforge, (ens) => reads.getHeader(ens, options)) as never
