/**
 * The reads of the indexer (the sdk's `Indexer` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Indexer from "@ensforge/sdk/effect/Indexer"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseIndexer from "@ensforge/sdk/Indexer"
import type * as IndexerModel from "@ensforge/sdk/IndexerModel"

import * as Read from "./Read.ts"

/**
 * Reads one name in full.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getName` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getName"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getName: Read.Read<
  PromiseIndexer.getName.Parameters,
  IndexerModel.Result<IndexerModel.IndexedNameDetail> | null,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getName", run: Indexer.getName })

/**
 * Reads a page of the names an address owns, manages or resolves to.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getNamesForAddress` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getNamesForAddress"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getNamesForAddress: Read.Read<
  PromiseIndexer.getNamesForAddress.Parameters,
  IndexerModel.Page<IndexerModel.AddressName>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getNamesForAddress", run: Indexer.getNamesForAddress })

/**
 * Reads a page of a name's subnames.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getSubnames` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getSubnames"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getSubnames: Read.Read<
  PromiseIndexer.getSubnames.Parameters,
  IndexerModel.Page<IndexerModel.Subname>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getSubnames", run: Indexer.getSubnames })

/**
 * Reads a page of a name's, an address's or a contract's events.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getHistory` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getHistory"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getHistory: Read.Read<
  PromiseIndexer.getHistory.Parameters,
  IndexerModel.Page<IndexerModel.IndexedEvent>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getHistory", run: Indexer.getHistory })

/**
 * Reads a page of events across names.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getEvents` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getEvents"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getEvents: Read.Read<
  PromiseIndexer.getEvents.Parameters,
  IndexerModel.Page<IndexerModel.IndexedEvent>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getEvents", run: Indexer.getEvents })

/**
 * Reads a page of names that match a query.
 *
 * **Details**
 *
 * The `Read` of `Indexer.search` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.search"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const search: Read.Read<
  PromiseIndexer.Query.Search,
  IndexerModel.Page<IndexerModel.IndexedName>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.search", run: Indexer.search })

/**
 * Reads names and addresses in one batch.
 *
 * **Details**
 *
 * The `Read` of `Indexer.lookup` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.lookup"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const lookup: Read.Read<
  PromiseIndexer.Query.Lookup,
  IndexerModel.Result<{ readonly results: ReadonlyArray<IndexerModel.LookupResult> }>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.lookup", run: Indexer.lookup })

/**
 * Reads a page of names that expire in a window.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getNamesByExpiry` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getNamesByExpiry"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getNamesByExpiry: Read.Read<
  PromiseIndexer.getNamesByExpiry.Parameters,
  IndexerModel.Page<IndexerModel.ExpiringName>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getNamesByExpiry", run: Indexer.getNamesByExpiry })

/**
 * Reads an address's primary name as the indexer saw it.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getPrimaryName` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getPrimaryName"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getPrimaryName: Read.Read<
  PromiseIndexer.getPrimaryName.Parameters,
  IndexerModel.Result<IndexerModel.IndexedPrimaryName>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getPrimaryName", run: Indexer.getPrimaryName })

/**
 * Reads the records of a name as the indexer saw them.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getRecords` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getRecords"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getRecords: Read.Read<
  PromiseIndexer.getRecords.Parameters,
  IndexerModel.Result<IndexerModel.IndexedRecords> | null,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getRecords", run: Indexer.getRecords })

/**
 * Reads a page of the roles accounts hold.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getPermissions` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getPermissions"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getPermissions: Read.Read<
  PromiseIndexer.getPermissions.Parameters,
  IndexerModel.Page<IndexerModel.PermissionRow>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getPermissions", run: Indexer.getPermissions })

/**
 * Reads one registry.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getRegistry` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getRegistry"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getRegistry: Read.Read<
  PromiseIndexer.getRegistry.Parameters,
  IndexerModel.Result<IndexerModel.IndexedRegistry> | null,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getRegistry", run: Indexer.getRegistry })

/**
 * Reads a page of a registry's labels.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getRegistryLabels` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getRegistryLabels"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getRegistryLabels: Read.Read<
  PromiseIndexer.getRegistryLabels.Parameters,
  IndexerModel.Page<IndexerModel.RegistryLabel>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getRegistryLabels", run: Indexer.getRegistryLabels })

/**
 * Reads one resolver.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getResolver` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getResolver"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getResolver: Read.Read<
  PromiseIndexer.getResolver.Parameters & PromiseIndexer.StrictOption,
  IndexerModel.Result<IndexerModel.IndexedResolver> | null,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getResolver", run: Indexer.getResolver })

/**
 * Reads a page of the names a resolver links.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getResolverLinks` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getResolverLinks"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getResolverLinks: Read.Read<
  PromiseIndexer.getResolver.Parameters,
  IndexerModel.Page<IndexerModel.ResolverLink>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getResolverLinks", run: Indexer.getResolverLinks })

/**
 * Reads a page of the roles a resolver grants.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getResolverRoles` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getResolverRoles"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getResolverRoles: Read.Read<
  PromiseIndexer.getResolver.Parameters,
  IndexerModel.Page<IndexerModel.ResolverRole>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getResolverRoles", run: Indexer.getResolverRoles })

/**
 * Reads a page of the resolvers an account holds roles on.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getResolvers` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getResolvers"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getResolvers: Read.Read<
  PromiseIndexer.getResolvers.Parameters,
  IndexerModel.Page<IndexerModel.RoleHolderResolver>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getResolvers", run: Indexer.getResolvers })

/**
 * Reads the namespace the indexer follows.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getNamespace` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getNamespace"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getNamespace: Read.Read<
  PromiseIndexer.getNamespace.Parameters,
  IndexerModel.Result<IndexerModel.NamespaceInfo> | null,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getNamespace", run: Indexer.getNamespace })

/**
 * Reads how far the indexer has indexed.
 *
 * **Details**
 *
 * The `Read` of `Indexer.getStatus` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Indexer.getStatus"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getStatus: Read.Read<
  PromiseIndexer.Query.GetStatus,
  IndexerModel.IndexerStatus,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Indexer.getStatus", run: Indexer.getStatus })
