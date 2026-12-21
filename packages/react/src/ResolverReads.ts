/**
 * The reads of resolvers (the sdk's `Resolver` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Resolver from "@ensforge/sdk/effect/Resolver"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseResolver from "@ensforge/sdk/Resolver"

import * as Read from "./Read.ts"

/**
 * Reads a name's resolver and the profiles it supports.
 *
 * **Details**
 *
 * The `Read` of `Resolver.get` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Resolver.get"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const get: Read.Read<PromiseResolver.get.Parameters, Resolver.Info | null, EnsforgeError.EnsforgeError> = Read
  .make({ key: "Resolver.get", run: Resolver.get })

/**
 * Reads the name a resolver links a name to.
 *
 * **Details**
 *
 * The `Read` of `Resolver.getLink` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Resolver.getLink"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getLink: Read.Read<PromiseResolver.getLink.Parameters, Resolver.Link | null, EnsforgeError.EnsforgeError> =
  Read.make({ key: "Resolver.getLink", run: Resolver.getLink })

/**
 * Reads the answer of a name's resolver to raw calldata.
 *
 * **Details**
 *
 * The `Read` of `Resolver.resolve` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Resolver.resolve"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const resolve: Read.Read<
  PromiseResolver.resolve.Parameters,
  PromiseResolver.resolve.Result,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Resolver.resolve", run: Resolver.resolve })

/**
 * Reads what changing a name's resolver with `records: "copy"` would copy.
 *
 * **Details**
 *
 * The `Read` of `Resolver.getRecordCopy` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Resolver.getRecordCopy"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getRecordCopy: Read.Read<
  PromiseResolver.getRecordCopy.Parameters,
  Resolver.RecordCopy,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Resolver.getRecordCopy", run: Resolver.getRecordCopy })
