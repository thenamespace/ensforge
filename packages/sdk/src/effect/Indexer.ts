/**
 * Indexer reads as Effects that need the `Ensforge` service: names, subnames, an address's names, history, records,
 * permissions, registries and resolvers, as an indexer serves them. The same values and types as the Promise API.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import type * as Stream from "effect/Stream"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as Root from "../Indexer.ts"
import type * as IndexerModel from "../IndexerModel.ts"
import * as pagination from "../internal/indexer/paginate.ts"
import * as reads from "../internal/indexer/reads.ts"
import * as waiting from "../internal/indexer/waitForBlock.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * An indexer the client reads through; see `Indexer.Indexer` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Indexer = Root.Indexer

/**
 * Types of `Indexer.Indexer`; see the Promise API.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace Indexer {
  /**
   * The query of each method.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Queries = Root.Indexer.Queries
  /**
   * The answer of each method.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Answers = Root.Indexer.Answers
  /**
   * The name of an indexer method.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Method = Root.Indexer.Method
  /**
   * What an adapter answers for an answer type.
   *
   * @stability stable
   * @category type-level
   * @since 1.3.0
   */
  export type Draft<A> = Root.Indexer.Draft<A>
  /**
   * What an adapter knows about the call besides its query.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Context = Root.Indexer.Context
  /**
   * An adapter whose methods return Effects, for `Indexer.make`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Adapter = Root.Indexer.Adapter
  /**
   * An adapter whose methods return Promises, for `Indexer.fromPromise`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type PromiseAdapter = Root.Indexer.PromiseAdapter
}

/**
 * A strict read fails instead of answering `null`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type StrictOption = Root.StrictOption

/**
 * A contract as reads take it: an address, on the client's chain unless `chainId` says otherwise.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ContractInput = Root.ContractInput

/**
 * Checks whether a value is an indexer.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isIndexer: (u: unknown) => u is Indexer = Root.isIndexer

/**
 * Makes an indexer from Effect functions; see `Indexer.make` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const make: (adapter: Indexer.Adapter) => Indexer = Root.make

/**
 * Makes an indexer from Promise functions; see `Indexer.fromPromise` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromPromise: (adapter: Indexer.PromiseAdapter) => Indexer = Root.fromPromise

/**
 * Every page of an indexer list as a stream, following `cursor` until the last page.
 *
 * **Details**
 *
 * Each page loads when the stream pulls it, so `Stream.take` stops the requests.
 *
 * **Example** (Every subname of a name)
 *
 * ```ts
 * import { Effect, Stream } from "effect"
 * import { Indexer } from "@ensforge/sdk/effect"
 *
 * const names = Indexer.paginate(Indexer.getSubnames, { name: "ens.eth", limit: 200 }).pipe(
 *   Stream.flatMap((page) => Stream.fromIterable(page.items)),
 *   Stream.map((subname) => subname.name),
 *   Stream.runCollect
 * )
 * ```
 *
 * @stability stable
 * @category combinators
 * @since 1.3.0
 */
export const paginate: <O extends object, A, E, R>(
  load: (options: NoInfer<O> & { readonly cursor?: string | undefined }) => Effect.Effect<IndexerModel.Page<A>, E, R>,
  options: O & { readonly cursor?: string | undefined }
) => Stream.Stream<IndexerModel.Page<A>, E, R> = pagination.stream

/**
 * Reads one name in full; see `Indexer.getName` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getName: {
  (
    options: Root.getName.Parameters & { readonly strict: true }
  ): Effect.Effect<IndexerModel.Result<IndexerModel.IndexedNameDetail>, EnsforgeError.EnsforgeError, Ensforge>
  (
    options: Root.getName.Parameters
  ): Effect.Effect<IndexerModel.Result<IndexerModel.IndexedNameDetail> | null, EnsforgeError.EnsforgeError, Ensforge>
} = (options: Root.getName.Parameters) => Effect.flatMap(Ensforge, (ens) => reads.getName(ens, options)) as never

/**
 * Lists the names an address relates to; see `Indexer.getNamesForAddress` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getNamesForAddress = (
  options: Root.getNamesForAddress.Parameters
): Effect.Effect<IndexerModel.Page<IndexerModel.AddressName>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getNamesForAddress(ens, options))

/**
 * Lists the direct children of a name; see `Indexer.getSubnames` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getSubnames = (
  options: Root.getSubnames.Parameters
): Effect.Effect<IndexerModel.Page<IndexerModel.Subname>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getSubnames(ens, options))

/**
 * Lists the events of a name or an address; see `Indexer.getHistory` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getHistory = (
  options: Root.getHistory.Parameters
): Effect.Effect<IndexerModel.Page<IndexerModel.IndexedEvent>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getHistory(ens, options))

/**
 * Lists events across names; see `Indexer.getEvents` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getEvents = (
  options: Root.getEvents.Parameters
): Effect.Effect<IndexerModel.Page<IndexerModel.IndexedEvent>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getEvents(ens, options))

/**
 * Searches names by label; see `Indexer.search` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const search = (
  options: Root.Query.Search
): Effect.Effect<IndexerModel.Page<IndexerModel.IndexedName>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.search(ens, options))

/**
 * Looks up names and addresses in one request; see `Indexer.lookup` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const lookup = (
  options: Root.Query.Lookup
): Effect.Effect<
  IndexerModel.Result<{ readonly results: ReadonlyArray<IndexerModel.LookupResult> }>,
  EnsforgeError.EnsforgeError,
  Ensforge
> => Effect.flatMap(Ensforge, (ens) => reads.lookup(ens, options))

/**
 * Lists names by expiry; see `Indexer.getNamesByExpiry` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getNamesByExpiry = (
  options: Root.getNamesByExpiry.Parameters
): Effect.Effect<IndexerModel.Page<IndexerModel.ExpiringName>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getNamesByExpiry(ens, options))

/**
 * Reads an address's primary name as the indexer knows it; see `Indexer.getPrimaryName` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getPrimaryName = (
  options: Root.getPrimaryName.Parameters
): Effect.Effect<IndexerModel.Result<IndexerModel.IndexedPrimaryName>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getPrimaryName(ens, options))

/**
 * Reads a name's records; see `Indexer.getRecords` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getRecords: {
  (
    options: Root.getRecords.Parameters & { readonly strict: true }
  ): Effect.Effect<IndexerModel.Result<IndexerModel.IndexedRecords>, EnsforgeError.EnsforgeError, Ensforge>
  (
    options: Root.getRecords.Parameters
  ): Effect.Effect<IndexerModel.Result<IndexerModel.IndexedRecords> | null, EnsforgeError.EnsforgeError, Ensforge>
} = (options: Root.getRecords.Parameters) => Effect.flatMap(Ensforge, (ens) => reads.getRecords(ens, options)) as never

/**
 * Lists who holds which powers; see `Indexer.getPermissions` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getPermissions = (
  options: Root.getPermissions.Parameters
): Effect.Effect<IndexerModel.Page<IndexerModel.PermissionRow>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getPermissions(ens, options))

/**
 * Reads an ENSv2 registry; see `Indexer.getRegistry` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getRegistry: {
  (
    options: Root.getRegistry.Parameters & { readonly strict: true }
  ): Effect.Effect<IndexerModel.Result<IndexerModel.IndexedRegistry>, EnsforgeError.EnsforgeError, Ensforge>
  (
    options: Root.getRegistry.Parameters
  ): Effect.Effect<IndexerModel.Result<IndexerModel.IndexedRegistry> | null, EnsforgeError.EnsforgeError, Ensforge>
} = (options: Root.getRegistry.Parameters) =>
  Effect.flatMap(Ensforge, (ens) => reads.getRegistry(ens, options)) as never

/**
 * Lists the labels of an ENSv2 registry; see `Indexer.getRegistryLabels` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getRegistryLabels = (
  options: Root.getRegistryLabels.Parameters
): Effect.Effect<IndexerModel.Page<IndexerModel.RegistryLabel>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getRegistryLabels(ens, options))

/**
 * Reads a resolver; see `Indexer.getResolver` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getResolver: {
  (
    options: Root.getResolver.Parameters & Root.StrictOption & { readonly strict: true }
  ): Effect.Effect<IndexerModel.Result<IndexerModel.IndexedResolver>, EnsforgeError.EnsforgeError, Ensforge>
  (
    options: Root.getResolver.Parameters & Root.StrictOption
  ): Effect.Effect<IndexerModel.Result<IndexerModel.IndexedResolver> | null, EnsforgeError.EnsforgeError, Ensforge>
} = (options: Root.getResolver.Parameters & Root.StrictOption) =>
  Effect.flatMap(Ensforge, (ens) => reads.getResolver(ens, options)) as never

/**
 * Lists the links of an ENSv2 resolver; see `Indexer.getResolverLinks` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getResolverLinks = (
  options: Root.getResolver.Parameters
): Effect.Effect<IndexerModel.Page<IndexerModel.ResolverLink>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getResolverLinks(ens, options))

/**
 * Lists the role grants of an ENSv2 resolver; see `Indexer.getResolverRoles` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getResolverRoles = (
  options: Root.getResolver.Parameters
): Effect.Effect<IndexerModel.Page<IndexerModel.ResolverRole>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getResolverRoles(ens, options))

/**
 * Lists the resolvers an address holds roles on; see `Indexer.getResolvers` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getResolvers = (
  options: Root.getResolvers.Parameters
): Effect.Effect<IndexerModel.Page<IndexerModel.RoleHolderResolver>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getResolvers(ens, options))

/**
 * Reads what the indexer serves for a namespace; see `Indexer.getNamespace` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getNamespace: {
  (
    options: Root.getNamespace.Parameters & { readonly strict: true }
  ): Effect.Effect<IndexerModel.Result<IndexerModel.NamespaceInfo>, EnsforgeError.EnsforgeError, Ensforge>
  (
    options?: Root.getNamespace.Parameters
  ): Effect.Effect<IndexerModel.Result<IndexerModel.NamespaceInfo> | null, EnsforgeError.EnsforgeError, Ensforge>
} = (options: Root.getNamespace.Parameters = {}) =>
  Effect.flatMap(Ensforge, (ens) => reads.getNamespace(ens, options)) as never

/**
 * Reads the indexer's health; see `Indexer.getStatus` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getStatus = (): Effect.Effect<IndexerModel.IndexerStatus, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getStatus(ens))

/**
 * Waits until the indexer has indexed a block; see `Indexer.waitForBlock` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const waitForBlock = (
  options: Root.waitForBlock.Parameters
): Effect.Effect<IndexerModel.ChainStatus, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => waiting.waitForBlock(ens, options))
