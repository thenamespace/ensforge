import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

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

// The routes about names: a name, its subnames and records, an address's names and primary name, search, lookup and
// expiry.

/** @internal */
export const methods = (rest: Rest): Implementations => ({
  getName: (query, context) =>
    orNull(Effect.gen(function*() {
      yield* rest.checkSnapshot(query)
      const { config, chainId } = yield* rest.prepare(context, query.namespace)
      const envelope = yield* rest.get(config, Wire.envelope(WireNames.NameRecord), {
        route: "/names/{name}",
        path: `/names/${encodeURIComponent(query.name)}`,
        query: { namespace: query.namespace, source: query.source, ...Params.snapshot(query) },
        resource: query.name
      })

      return { ...MapNames.detail(envelope.data), ...Map.meta(envelope.meta, chainId, rest.id) }
    })),

  getNamesForAddress: Effect.fnUntraced(function*(query, context) {
    const { config, chainId } = yield* rest.prepare(context, query.namespace)

    return yield* rest.list(
      config,
      WireNames.AddressName,
      {
        route: "/addresses/{address}/names",
        path: `/addresses/${query.address}/names`,
        query: Params.addressNames(query),
        resource: query.address
      },
      MapNames.addressName,
      chainId
    )
  }),

  getSubnames: Effect.fnUntraced(function*(query, context) {
    const { config, chainId } = yield* rest.prepare(context, query.namespace)

    return yield* rest.list(
      config,
      WireNames.Subname,
      {
        route: "/names/{name}/subnames",
        path: `/names/${encodeURIComponent(query.name)}/subnames`,
        query: Params.subnames(query),
        resource: query.name
      },
      MapNames.subname,
      chainId
    )
  }),

  search: Effect.fnUntraced(function*(query, context) {
    const { config, chainId } = yield* rest.prepare(context, query.namespace)

    return yield* rest.list(
      config,
      WireNames.SearchName,
      { route: "/search", path: "/search", query: Params.search(query) },
      MapNames.name,
      chainId
    )
  }),

  lookup: Effect.fnUntraced(function*(query, context) {
    const { config, chainId } = yield* rest.prepare(context, query.namespace)
    const envelope = yield* rest.get(config, Wire.envelope(Schema.Array(WireOther.LookupResult)), {
      route: "/lookup",
      path: "/lookup",
      body: Params.lookup(query)
    })

    return { results: Arr.map(envelope.data, MapOther.lookupResult), ...Map.meta(envelope.meta, chainId, rest.id) }
  }),

  getNamesByExpiry: Effect.fnUntraced(function*(query, context) {
    const { config, chainId } = yield* rest.prepare(context, query.namespace)

    return yield* rest.list(
      config,
      WireNames.SearchName,
      {
        route: "/names",
        path: "/names",
        query: Params.expiry(query),
        repeat: ["expires_window", "grace_ends_window"]
      },
      MapNames.expiringName,
      chainId
    )
  }),

  getPrimaryName: Effect.fnUntraced(function*(query, context) {
    const { config, chainId } = yield* rest.prepare(context, query.namespace)
    const envelope = yield* rest.get(config, Wire.envelope(WireOther.PrimaryName), {
      route: "/addresses/{address}/primary-name",
      path: `/addresses/${query.address}/primary-name`,
      query: { coin_type: query.coinType, namespace: query.namespace, source: query.source },
      resource: query.address
    })

    return { ...MapOther.primaryName(envelope.data), ...Map.meta(envelope.meta, chainId, rest.id) }
  }),

  getRecords: (query, context) =>
    orNull(Effect.gen(function*() {
      yield* rest.checkSnapshot(query)
      const { config, chainId } = yield* rest.prepare(context, query.namespace)
      const byResolver = query.resolver !== undefined
      const envelope = yield* rest.get(config, Wire.envelope(WireOther.NameRecords), {
        route: byResolver ? "/resolvers/{chain_id}/{address}/records" : "/names/{name}/records",
        path: query.resolver === undefined
          ? `/names/${encodeURIComponent(query.name)}/records`
          : `/resolvers/${query.resolver.chainId}/${query.resolver.address}/records`,
        query: Params.records(query),
        resource: query.name
      })

      return { ...MapOther.records(envelope.data), ...Map.meta(envelope.meta, chainId, rest.id) }
    }))
})
