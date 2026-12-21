import * as Effect from "effect/Effect"

import * as IndexerError from "../../../IndexerError.ts"
import { orNull } from "../http.ts"
import type { Implementations } from "../indexer.ts"
import * as Map from "../map/common.ts"
import * as MapNames from "../map/names.ts"
import * as MapOther from "../map/other.ts"
import * as Params from "../params.ts"
import * as Wire from "../wire/common.ts"
import * as WireNames from "../wire/names.ts"
import * as WireOther from "../wire/other.ts"
import type { Rest } from "./rest.ts"

// The routes about history, permissions, registries, resolvers, namespaces and the indexer itself.

/** @internal */
export const methods = (rest: Rest): Implementations => ({
  getHistory: Effect.fnUntraced(function*(query, context) {
    const { config, chainId } = yield* rest.prepare(context, query.namespace)
    const byName = query.name !== undefined

    return yield* rest.list(
      config,
      WireOther.HistoryEvent,
      {
        route: byName ? "/names/{name}/history" : "/addresses/{address}/history",
        path: query.name === undefined
          ? `/addresses/${query.address}/history`
          : `/names/${encodeURIComponent(query.name)}/history`,
        query: Params.history(query),
        resource: query.name ?? query.address
      },
      (row) => MapOther.event(row),
      chainId
    )
  }),

  getEvents: Effect.fnUntraced(function*(query, context) {
    const { config, chainId } = yield* rest.prepare(context, query.namespace)

    return yield* rest.list(
      config,
      WireOther.HistoryEvent,
      { route: "/events", path: "/events", query: Params.events(query) },
      (row) => MapOther.event(row, query.name),
      chainId
    )
  }),

  getPermissions: Effect.fnUntraced(function*(query, context) {
    const { config, chainId } = yield* rest.prepare(context, query.namespace)

    return yield* rest.list(
      config,
      WireOther.PermissionRow,
      { route: "/permissions", path: "/permissions", query: Params.permissions(query) },
      MapOther.permission,
      chainId
    )
  }),

  getRegistry: (query, context) =>
    orNull(Effect.gen(function*() {
      yield* rest.checkSnapshot(query)
      const { config } = yield* rest.prepare(context, undefined)
      const envelope = yield* rest.get(config, Wire.envelope(WireOther.RegistryOverview), {
        route: "/registries/{chain_id}/{address}",
        path: `/registries/${query.chainId}/${query.address}`,
        query: { include: query.includeCounts === true ? ["counts"] : undefined, ...Params.snapshot(query) },
        resource: query.address
      })

      return { ...MapOther.registry(envelope.data), ...Map.meta(envelope.meta, query.chainId, rest.id) }
    })),

  getRegistryLabels: Effect.fnUntraced(function*(query, context) {
    const { config } = yield* rest.prepare(context, undefined)

    return yield* rest.list(
      config,
      WireNames.RegistryLabel,
      {
        route: "/registries/{chain_id}/{address}/labels",
        path: `/registries/${query.chainId}/${query.address}/labels`,
        query: { owner: query.owner, exclude_owner: query.excludeOwner, ...Params.paging(query) },
        resource: query.address
      },
      MapNames.registryLabel,
      query.chainId
    )
  }),

  getResolver: (query, context) =>
    orNull(Effect.gen(function*() {
      yield* rest.checkSnapshot(query)
      const { config } = yield* rest.prepare(context, undefined)
      const envelope = yield* rest.get(config, Wire.envelope(WireOther.ResolverOverview), {
        route: "/resolvers/{chain_id}/{address}",
        path: `/resolvers/${query.chainId}/${query.address}`,
        query: { ...Params.snapshot(query), ...Params.paging(query) },
        resource: query.address
      })

      return { ...MapOther.resolver(envelope.data), ...Map.meta(envelope.meta, query.chainId, rest.id) }
    })),

  getResolverLinks: Effect.fnUntraced(function*(query, context) {
    yield* rest.checkSnapshot(query)
    const { config } = yield* rest.prepare(context, undefined)

    return yield* rest.list(
      config,
      WireOther.ResolverLink,
      {
        route: "/resolvers/{chain_id}/{address}/links",
        path: `/resolvers/${query.chainId}/${query.address}/links`,
        query: { ...Params.snapshot(query), ...Params.paging(query) },
        resource: query.address
      },
      MapOther.resolverLink,
      query.chainId
    )
  }),

  getResolverRoles: Effect.fnUntraced(function*(query, context) {
    yield* rest.checkSnapshot(query)
    const { config } = yield* rest.prepare(context, undefined)

    return yield* rest.list(
      config,
      WireOther.ResolverRole,
      {
        route: "/resolvers/{chain_id}/{address}/roles",
        path: `/resolvers/${query.chainId}/${query.address}/roles`,
        query: { ...Params.snapshot(query), ...Params.paging(query) },
        resource: query.address
      },
      MapOther.resolverRole,
      query.chainId
    )
  }),

  ...(rest.features.resolversByRoleHolder
    ? {
      getResolvers: Effect.fnUntraced(function*(query, context) {
        const { config, chainId } = yield* rest.prepare(context, undefined)
        const route = "/resolvers"

        return yield* rest.list(
          config,
          WireOther.RoleHolderResolver,
          {
            route,
            path: route,
            query: { role_holder: query.roleHolder, chain_id: query.chainId, ...Params.paging(query) }
          },
          MapOther.roleHolderResolver,
          chainId
        ).pipe(
          // A list answers an empty page for no matches, so a 404 is a server without the route (bigname before
          // v0.14).
          Effect.catchReason("IndexerError", "IndexerNotFound", (reason) =>
            Effect.fail(
              new IndexerError.IndexerError({
                reason: new IndexerError.IndexerUnsupported({
                  indexer: rest.id,
                  route,
                  status: reason.status,
                  detail: "it does not serve resolvers by role holder"
                })
              })
            ))
        )
      })
    } satisfies Implementations
    : {}),

  getNamespace: (query, context) =>
    orNull(Effect.gen(function*() {
      const config = yield* rest.configOf(context.chainId)
      const envelope = yield* rest.get(config, Wire.envelope(WireOther.Namespace), {
        route: "/namespaces/{namespace}",
        path: `/namespaces/${query.namespace}`,
        resource: query.namespace
      })

      return { ...MapOther.namespace(envelope.data), ...Map.meta(envelope.meta, context.chainId, rest.id) }
    })),

  getStatus: Effect.fnUntraced(function*(_query, context) {
    const config = yield* rest.configOf(context.chainId)
    const envelope = yield* rest.get(config, Wire.envelope(WireOther.StatusData), { route: "/status", path: "/status" })

    return MapOther.status(envelope.data, rest.id)
  })
})
