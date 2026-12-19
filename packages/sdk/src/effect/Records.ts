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
import type * as Root from "../Records.ts"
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
