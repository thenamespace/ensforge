import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Str from "effect/String"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Indexer from "../../Indexer.ts"
import type * as IndexerModel from "../../IndexerModel.ts"
import { callIndexer, orNotFound } from "./call.ts"
import * as Input from "./input.ts"

// The reads check and normalize their options into the queries adapters receive, then ask the client's indexer.

// The options without the ones only the read uses (`signal`, `strict`).
const queryOf = <O extends object>(options: O): Omit<O, "signal" | "strict"> => {
  const { signal: _signal, strict: _strict, ...query } = options as O & { signal?: unknown; strict?: unknown }

  return query
}

const indexerId = (ens: Ensforge.Ensforge) => ens.config.indexer?.id

/** @internal */
export const getName = Effect.fn("Indexer.getName")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getName.Parameters
): Effect.fn.Return<IndexerModel.Result<IndexerModel.IndexedNameDetail> | null, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getName", ensName: options.name }
  const { name, namespace } = yield* Input.nameInput(ens, options.name, options.namespace, context)
  const answer = yield* callIndexer(ens, "getName", { ...queryOf(options), name, namespace }, context)

  return yield* orNotFound(answer, { strict: options.strict, resource: name, indexer: indexerId(ens) }, context)
})

/** @internal */
export const getNamesForAddress = Effect.fn("Indexer.getNamesForAddress")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getNamesForAddress.Parameters
): Effect.fn.Return<IndexerModel.Page<IndexerModel.AddressName>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getNamesForAddress" }
  const { coin, ...rest } = queryOf(options)
  const query: Indexer.Query.GetNamesForAddress = {
    ...rest,
    address: yield* Input.address(options.address, context),
    coinType: coin === "evm" ? coin : yield* Input.coinType(coin, context),
    parent: yield* Input.optionalName(options.parent, context)
  }

  return yield* callIndexer(ens, "getNamesForAddress", query, context)
})

/** @internal */
export const getSubnames = Effect.fn("Indexer.getSubnames")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getSubnames.Parameters
): Effect.fn.Return<IndexerModel.Page<IndexerModel.Subname>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getSubnames", ensName: options.name }
  const { name, namespace } = yield* Input.nameInput(ens, options.name, options.namespace, context, true)

  return yield* callIndexer(ens, "getSubnames", { ...queryOf(options), name, namespace }, context)
})

/** @internal */
export const getHistory = Effect.fn("Indexer.getHistory")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getHistory.Parameters
): Effect.fn.Return<IndexerModel.Page<IndexerModel.IndexedEvent>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getHistory", ensName: options.name }
  const { name: byName, address: byAddress, relation, includeChildRegistrations, ...filters } = queryOf(options)
  if (byName !== undefined) {
    const { name, namespace } = yield* Input.nameInput(ens, byName, options.namespace, context)

    return yield* callIndexer(ens, "getHistory", { ...filters, name, namespace, includeChildRegistrations }, context)
  }
  if (byAddress === undefined) {
    return yield* Input.invalidArgument("options", options, "pass `name` or `address`", context)
  }

  const address = yield* Input.address(byAddress, context)

  return yield* callIndexer(ens, "getHistory", { ...filters, address, relation }, context)
})

/** @internal */
export const getEvents = Effect.fn("Indexer.getEvents")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getEvents.Parameters
): Effect.fn.Return<IndexerModel.Page<IndexerModel.IndexedEvent>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getEvents", ensName: options.name }
  const query: Indexer.Query.GetEvents = {
    ...queryOf(options),
    name: yield* Input.optionalName(options.name, context),
    address: yield* Input.optionalAddress(options.address, context),
    resolver: options.resolver === undefined ? undefined : yield* Input.contract(ens, options.resolver, context),
    contract: yield* Input.optionalAddress(options.contract, context)
  }

  return yield* callIndexer(ens, "getEvents", query, context)
})

/** @internal */
export const search = Effect.fn("Indexer.search")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.Query.Search
): Effect.fn.Return<IndexerModel.Page<IndexerModel.IndexedName>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.search" }
  const text = Str.toLowerCase(Str.trim(options.query))
  if (text === "") return yield* Input.invalidArgument("query", options.query, "the query is blank", context)

  return yield* callIndexer(ens, "search", { ...queryOf(options), query: text }, context)
})

/** @internal */
export const lookup = Effect.fn("Indexer.lookup")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.Query.Lookup
): Effect.fn.Return<
  IndexerModel.Result<{ readonly results: ReadonlyArray<IndexerModel.LookupResult> }>,
  EnsforgeError.EnsforgeError
> {
  const context = { operation: "Indexer.lookup" }
  const count = options.inputs.length
  if (count === 0 || count > 1000) {
    return yield* Input.invalidArgument("inputs", count, "lookup takes 1 to 1,000 names and addresses", context)
  }

  return yield* callIndexer(ens, "lookup", queryOf(options), context)
})

/** @internal */
export const getNamesByExpiry = Effect.fn("Indexer.getNamesByExpiry")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getNamesByExpiry.Parameters
): Effect.fn.Return<IndexerModel.Page<IndexerModel.ExpiringName>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getNamesByExpiry" }
  const query: Indexer.Query.GetNamesByExpiry = {
    ...queryOf(options),
    namespace: options.namespace ?? "ens",
    parent: yield* Input.optionalName(options.parent, context)
  }

  return yield* callIndexer(ens, "getNamesByExpiry", query, context)
})

/** @internal */
export const getPrimaryName = Effect.fn("Indexer.getPrimaryName")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getPrimaryName.Parameters
): Effect.fn.Return<IndexerModel.Result<IndexerModel.IndexedPrimaryName>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getPrimaryName" }
  const { coin, ...rest } = queryOf(options)
  const query: Indexer.Query.GetPrimaryName = {
    ...rest,
    address: yield* Input.address(options.address, context),
    coinType: yield* Input.coinType(coin, context)
  }

  return yield* callIndexer(ens, "getPrimaryName", query, context)
})

/** @internal */
export const getRecords = Effect.fn("Indexer.getRecords")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getRecords.Parameters
): Effect.fn.Return<IndexerModel.Result<IndexerModel.IndexedRecords> | null, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getRecords", ensName: options.name }
  const { name, namespace } = yield* Input.nameInput(ens, options.name, options.namespace, context)
  const resolver = options.resolver === undefined ? undefined : yield* Input.contract(ens, options.resolver, context)
  const answer = yield* callIndexer(ens, "getRecords", { ...queryOf(options), name, namespace, resolver }, context)

  return yield* orNotFound(answer, { strict: options.strict, resource: name, indexer: indexerId(ens) }, context)
})

/** @internal */
export const getPermissions = Effect.fn("Indexer.getPermissions")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getPermissions.Parameters
): Effect.fn.Return<IndexerModel.Page<IndexerModel.PermissionRow>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getPermissions", ensName: options.name }
  const subjects = Arr.filter(
    [options.name, options.registrationId, options.address, options.registry],
    (subject) => subject !== undefined
  )
  if (subjects.length !== 1) {
    return yield* Input.invalidArgument(
      "options",
      subjects.length,
      "pass exactly one of `name`, `registrationId`, `address` and `registry`",
      context
    )
  }

  const { name: byName, registrationId, address: byAddress, registry: byRegistry, ...rest } = queryOf(options)
  if (byName !== undefined) {
    const { name, namespace } = yield* Input.nameInput(ens, byName, rest.namespace, context)

    return yield* callIndexer(ens, "getPermissions", { ...rest, name, namespace }, context)
  }
  if (byAddress !== undefined) {
    const address = yield* Input.address(byAddress, context)

    return yield* callIndexer(ens, "getPermissions", { ...rest, address }, context)
  }
  if (byRegistry !== undefined) {
    const registry = yield* Input.contract(ens, byRegistry, context)

    return yield* callIndexer(ens, "getPermissions", { ...rest, registry }, context)
  }

  // The check above leaves `registrationId` as the one subject.
  return yield* callIndexer(ens, "getPermissions", { ...rest, registrationId: registrationId as string }, context)
})

/** @internal */
export const getRegistry = Effect.fn("Indexer.getRegistry")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getRegistry.Parameters
): Effect.fn.Return<IndexerModel.Result<IndexerModel.IndexedRegistry> | null, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getRegistry" }
  const registry = yield* Input.contract(ens, options, context)
  const answer = yield* callIndexer(ens, "getRegistry", { ...queryOf(options), ...registry }, context)

  return yield* orNotFound(
    answer,
    { strict: options.strict, resource: registry.address, indexer: indexerId(ens) },
    context
  )
})

/** @internal */
export const getRegistryLabels = Effect.fn("Indexer.getRegistryLabels")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getRegistryLabels.Parameters
): Effect.fn.Return<IndexerModel.Page<IndexerModel.RegistryLabel>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getRegistryLabels" }
  const query: Indexer.Query.GetRegistryLabels = {
    ...queryOf(options),
    ...yield* Input.contract(ens, options, context),
    owner: yield* Input.optionalAddress(options.owner, context),
    excludeOwner: yield* Input.optionalAddress(options.excludeOwner, context)
  }

  return yield* callIndexer(ens, "getRegistryLabels", query, context)
})

/** @internal */
export const getResolver = Effect.fn("Indexer.getResolver")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getResolver.Parameters & Indexer.StrictOption
): Effect.fn.Return<IndexerModel.Result<IndexerModel.IndexedResolver> | null, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getResolver" }
  const resolver = yield* Input.contract(ens, options, context)
  const answer = yield* callIndexer(ens, "getResolver", { ...queryOf(options), ...resolver }, context)

  return yield* orNotFound(
    answer,
    { strict: options.strict, resource: resolver.address, indexer: indexerId(ens) },
    context
  )
})

/** @internal */
export const getResolverLinks = Effect.fn("Indexer.getResolverLinks")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getResolver.Parameters
): Effect.fn.Return<IndexerModel.Page<IndexerModel.ResolverLink>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getResolverLinks" }
  const resolver = yield* Input.contract(ens, options, context)

  return yield* callIndexer(ens, "getResolverLinks", { ...queryOf(options), ...resolver }, context)
})

/** @internal */
export const getResolverRoles = Effect.fn("Indexer.getResolverRoles")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getResolver.Parameters
): Effect.fn.Return<IndexerModel.Page<IndexerModel.ResolverRole>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getResolverRoles" }
  const resolver = yield* Input.contract(ens, options, context)

  return yield* callIndexer(ens, "getResolverRoles", { ...queryOf(options), ...resolver }, context)
})

/** @internal */
export const getResolvers = Effect.fn("Indexer.getResolvers")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getResolvers.Parameters
): Effect.fn.Return<IndexerModel.Page<IndexerModel.RoleHolderResolver>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getResolvers" }
  const roleHolder = yield* Input.address(options.roleHolder, context)

  return yield* callIndexer(ens, "getResolvers", { ...queryOf(options), roleHolder }, context)
})

/** @internal */
export const getNamespace = Effect.fn("Indexer.getNamespace")(function*(
  ens: Ensforge.Ensforge,
  options: Indexer.getNamespace.Parameters
): Effect.fn.Return<IndexerModel.Result<IndexerModel.NamespaceInfo> | null, EnsforgeError.EnsforgeError> {
  const context = { operation: "Indexer.getNamespace" }
  const namespace = options.namespace ?? "ens"
  const answer = yield* callIndexer(ens, "getNamespace", { namespace }, context)

  return yield* orNotFound(answer, { strict: options.strict, resource: namespace, indexer: indexerId(ens) }, context)
})

/** @internal */
export const getStatus = Effect.fn("Indexer.getStatus")(function*(
  ens: Ensforge.Ensforge
): Effect.fn.Return<IndexerModel.IndexerStatus, EnsforgeError.EnsforgeError> {
  return yield* callIndexer(ens, "getStatus", {}, { operation: "Indexer.getStatus" })
})
