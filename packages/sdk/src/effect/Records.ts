/**
 * ENS records: addresses, texts, content hashes, ABIs and the other resolver profiles, read wherever a name lives.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import type * as Result from "effect/Result"

import type * as CoinType from "../CoinType.ts"
import type * as ContentHash from "../ContentHash.ts"
import type * as EnsforgeError from "../EnsforgeError.ts"
import type * as InputError from "../InputError.ts"
import * as reads from "../internal/records/get.ts"
import * as typed from "../internal/records/typed.ts"
import * as validation from "../internal/records/validate.ts"
import * as Root from "../Records.ts"
import type * as ResolverError from "../ResolverError.ts"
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

/**
 * The standard text record keys: ENSIP-5's global keys, ENSIP-18's profile keys, and the service keys the ENS apps
 * offer; see `Records.textKeys` in the Promise API.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const textKeys: typeof Root.textKeys = Root.textKeys

/**
 * A standard text record key, from `Records.textKeys`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type TextKey = Root.TextKey

/**
 * Checks record values as `Records.set` does before it reads the chain; see `Records.validate` in the Promise API.
 *
 * **Example** (Checking a form)
 *
 * ```ts import.meta.vitest
 * import { Records } from "@ensforge/sdk/effect"
 * import { Effect } from "effect"
 *
 * const error = await Effect.runPromise(Effect.flip(Records.validate({ addresses: { eth: "0x1234" } })))
 * error.reason._tag // => "InvalidAddress"
 * ```
 *
 * @stability stable
 * @category validation
 * @since 1.3.0
 */
export const validate: (changes: Changes) => Effect.Effect<Changes, InputError.InputError> = validation.validate

/**
 * The records a `Records.Schema` declares.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type SchemaFields = Root.SchemaFields

/**
 * An app's own records, declared once and read and written with their types.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Schema<F extends SchemaFields = SchemaFields> = Root.Schema<F>

/**
 * The records of a `Records.Schema`, decoded.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Typed<S extends Schema> = Root.Typed<S>

/**
 * Changes to the records of a `Records.Schema`, typed.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type TypedChanges<S extends Schema> = Root.TypedChanges<S>

/**
 * Declares an app's own records with Effect `Schema` codecs; see `Records.schema` in the Promise API.
 *
 * **Example** (A profile)
 *
 * ```ts import.meta.vitest
 * import { Records } from "@ensforge/sdk/effect"
 * import { Schema } from "effect"
 *
 * const Profile = Records.schema({ texts: { "com.example.level": Schema.FiniteFromString } })
 *
 * Profile.selection // => { texts: ["com.example.level"] }
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const schema: <const F extends SchemaFields>(fields: F) => Schema<F> = Root.schema

/**
 * Decodes records read for a `Records.Schema` into its types; see `Records.decodeTyped` in the Promise API.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decodeTyped: <S extends Schema>(
  schema: S,
  records: Root.decodeTyped.Input
) => Result.Result<Typed<S>, ResolverError.ResolverError> = Root.decodeTyped

/**
 * Encodes typed changes to the records of a `Records.Schema`; see `Records.encodeTyped` in the Promise API.
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encodeTyped: <S extends Schema>(
  schema: S,
  changes: TypedChanges<S>
) => Result.Result<Changes, InputError.InputError> = Root.encodeTyped

/**
 * Reads the records a `Records.Schema` declares and decodes them; see `Records.getTyped` in the Promise API.
 *
 * **Example** (Reading an app's settings)
 *
 * ```ts
 * import { Records } from "@ensforge/sdk/effect"
 * import { Effect, Schema } from "effect"
 *
 * const Profile = Records.schema({ texts: { "com.example.level": Schema.FiniteFromString } })
 *
 * const level = Effect.map(
 *   Records.getTyped({ name: "nick.eth", schema: Profile }),
 *   (profile) => profile.texts["com.example.level"]
 * )
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getTyped = <S extends Schema>(
  options: Root.getTyped.Parameters<S>
): Effect.Effect<Typed<S>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => typed.get(ens, options))

/**
 * Writes records a `Records.Schema` declares, encoded from their types; see `Records.setTyped` in the Promise API.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setTyped: <S extends Schema>(
  options: Root.setTyped.Options<S>
) => Write.Write<void, Root.set.ErrorType> = Root.setTyped
