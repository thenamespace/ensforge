/**
 * Reads as values: a stable key paired with the sdk Effect function that reads. Hooks, prefetching and atoms take a
 * `Read` and cache its answers by key.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as EnsforgeService from "@ensforge/sdk/effect/Ensforge"
import * as Ensforge from "@ensforge/sdk/Ensforge"
import type * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type * as Schema from "effect/Schema"
import type * as Types from "effect/Types"

import { optionsKey } from "./internal/optionsKey.ts"

const TypeId = "~@ensforge/react/Read" as const

/**
 * A read: what to call to read, and the key its answers are cached, hydrated and invalidated under.
 *
 * **Details**
 *
 * - `key` names the read. It must be unique per read and identical on the server and in the browser, since
 *   hydration matches reads by key.
 * - `run` is an Effect function that reads with the provided `Ensforge` client, such as `Records.getText` from
 *   `@ensforge/sdk/effect`.
 * - `schema` encodes values to JSON for server rendering, for values with classes or dates. Without it, values go
 *   through a JSON codec that keeps bigints and bytes.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Read<in Options, out A, out E> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: {
    readonly _Options: Types.Contravariant<Options>
    readonly _A: Types.Covariant<A>
    readonly _E: Types.Covariant<E>
  }
  /** The read's stable name, such as `"Records.getText"`: the prefix of its cache key. */
  readonly key: string
  /** Reads with the provided client. */
  readonly run: (options: Options) => Effect.Effect<A, E, EnsforgeService.Ensforge>
  /** Encodes values to JSON and back for server rendering. */
  readonly schema?: Schema.Codec<A, Schema.Json> | undefined
}

/**
 * Types of `Read.Read`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace Read {
  /**
   * Any read.
   *
   * @stability stable
   * @category utility types
   * @since 1.3.0
   */
  export type Any = Read<any, any, any>

  /**
   * The options a read takes.
   *
   * @stability stable
   * @category utility types
   * @since 1.3.0
   */
  export type Options<R> = R extends Read<infer O, infer _A, infer _E> ? O : never

  /**
   * What a read returns.
   *
   * @stability stable
   * @category utility types
   * @since 1.3.0
   */
  export type Success<R> = R extends Read<infer _O, infer A, infer _E> ? A : never

  /**
   * What a read fails with.
   *
   * @stability stable
   * @category utility types
   * @since 1.3.0
   */
  export type Error<R> = R extends Read<infer _O, infer _A, infer E> ? E : never
}

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: { _Options: (o: unknown) => o, _A: (a: unknown) => a, _E: (e: unknown) => e },
  toJSON(this: Read.Any) {
    return { _id: "Read", key: this.key }
  }
}

/**
 * Checks whether a value is a read.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isRead = (u: unknown): u is Read<never, unknown, unknown> => Predicate.hasProperty(u, TypeId)

/**
 * Makes a read from a key and an Effect function that reads with the provided `Ensforge` client.
 *
 * **When to use**
 *
 * Use to read what ensforge has no definition for, such as your own composition of sdk reads.
 *
 * **Gotchas**
 *
 * - Make each read once, at the top level of a module. Its cache is keyed by `key`, and two reads with one key and
 *   different `run` functions in one app are an error.
 * - The key must be the same on the server and in the browser, or hydrated values are skipped and read again.
 *
 * **Example** (A read of a name's URL)
 *
 * ```ts import.meta.vitest
 * import { Read } from "@ensforge/react"
 * import { Records } from "@ensforge/sdk/effect"
 *
 * const url = Read.make({
 *   key: "app/url",
 *   run: (options: { readonly name: string }) => Records.getText({ name: options.name, key: "url" })
 * })
 *
 * url.key // => "app/url"
 * Read.isRead(url) // => true
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const make = <Options, A, E>(options: {
  readonly key: string
  readonly run: (options: Options) => Effect.Effect<A, E, EnsforgeService.Ensforge>
  readonly schema?: Schema.Codec<A, Schema.Json> | undefined
}): Read<Options, A, E> => {
  const self = Object.create(Proto)
  self.key = options.key
  self.run = options.run
  if (options.schema !== undefined) self.schema = options.schema

  return self
}

/**
 * The key a read's answer to `options` is cached, hydrated and invalidated under:
 * `ensforge:<client>:<read>:<options>`.
 *
 * **Details**
 *
 * - `<client>` is `Ensforge.cacheKey(client)`: the chain and its deployment, the signer's account, the indexer and the
 *   block tag, so clients that answer alike share answers and two accounts never do.
 * - `<options>` is canonical: fields sorted; `undefined` fields, callbacks and `signal` dropped; the top-level `name`,
 *   `names` and `parent` normalized; top-level addresses but `key` lowercased; bigints as `123n`. Nested fields are kept as
 *   given.
 *
 * **Example** (The key of a text record read)
 *
 * ```ts import.meta.vitest
 * import { Read } from "@ensforge/react"
 * import { Ensforge } from "@ensforge/sdk"
 * import { Records } from "@ensforge/sdk/effect"
 * import { mainnet } from "viem/chains"
 *
 * const text = Read.make({ key: "Records.getText", run: Records.getText })
 *
 * const key = Read.keyOf(text, Ensforge.make({ chain: mainnet }), { name: "Nick.eth", key: "url" })
 *
 * key // => 'ensforge:1:::Records.getText:{"key":"url","name":"nick.eth"}'
 * ```
 *
 * @stability stable
 * @category getters
 * @since 1.3.0
 */
export const keyOf = (read: Read.Any, client: Ensforge.Ensforge, options: unknown): string =>
  `ensforge:${Ensforge.cacheKey(client)}:${read.key}:${optionsKey(options)}`
