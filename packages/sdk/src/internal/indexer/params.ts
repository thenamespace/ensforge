import * as Arr from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Str from "effect/String"
import { isAddress } from "viem"

import type * as Indexer from "../../Indexer.ts"
import type { QueryValue } from "./http.ts"

// Query strings of bigname's REST routes, from the queries adapters receive.

type Params = Readonly<Record<string, QueryValue>>

// Unix seconds, as the decimal string the indexer takes.
const seconds = (value: bigint | Date | undefined): string | undefined =>
  value === undefined
    ? undefined
    : value instanceof Date
    ? String(Math.floor(value.getTime() / 1000))
    : value.toString()

// One value or several, in the indexer's snake_case (`roleHolder` to `role_holder`, `ensV1` to `ens_v1`).
const snakeList = (value: string | ReadonlyArray<string> | undefined): ReadonlyArray<string> | undefined =>
  value === undefined
    ? undefined
    : Arr.map(Predicate.isString(value) ? [value] : value, Str.camelToSnake)

const sortKeys: Readonly<Record<string, string>> = {
  name: "name",
  expiry: "expires_at",
  registered: "registered_at",
  created: "created_at",
  graceEnd: "grace_ends_at"
}

const window = (range: Indexer.Query.Window): string => `${seconds(range.after)}..${seconds(range.before)}`

const include = (...values: ReadonlyArray<string | false>): ReadonlyArray<string> | undefined => {
  const included = Arr.filter(values, Predicate.isString)

  return included.length === 0 ? undefined : included
}

const contract = (ref: { readonly chainId: number; readonly address: string } | undefined) =>
  ref === undefined ? undefined : `${ref.chainId}:${ref.address}`

/** @internal */
export const snapshot = (query: Indexer.Query.Snapshot): Params => ({
  at: query.at === undefined ? undefined : "token" in query.at ? query.at.token : seconds(query.at.timestamp),
  finality: query.finality
})

/** @internal */
export const paging = (query: Indexer.Query.List): Params => ({
  page_size: query.limit,
  cursor: query.cursor,
  include: include(query.includeTotal === true && "total_count")
})

/** @internal */
export const addressNames = (query: Indexer.Query.GetNamesForAddress): Params => ({
  ...paging(query),
  namespace: query.namespace,
  relation: query.relation === undefined || query.relation === "any" ? query.relation : snakeList(query.relation),
  coin_type: query.coinType,
  parent: query.parent,
  authority: snakeList(query.authority),
  is_migrated: query.migrated,
  expires_after: seconds(query.expiresAfter),
  expires_before: seconds(query.expiresBefore),
  q: query.search,
  match: query.match,
  sort: query.sort === undefined ? undefined : sortKeys[query.sort],
  order: query.order,
  dedupe: query.dedupe
})

/** @internal */
export const subnames = (query: Indexer.Query.GetSubnames): Params => ({
  ...paging(query),
  namespace: query.namespace,
  q: query.search,
  match: query.match,
  sort: query.sort === undefined ? undefined : sortKeys[query.sort],
  order: query.order,
  include_expired: query.includeExpired
})

const historyFilters = (query: Indexer.Query.HistoryFilters): Params => ({
  ...paging(query),
  type: query.types,
  exclude_type: query.excludeTypes,
  record_key: query.recordKey,
  from_timestamp: seconds(query.from),
  to_timestamp: seconds(query.to),
  order: query.order
})

/** @internal */
export const history = (query: Indexer.Query.GetHistory): Params => ({
  ...historyFilters(query),
  namespace: query.namespace,
  scope: query.scope,
  relation: query.name === undefined ? snakeList(query.relation) : undefined,
  include: include(
    query.includeData !== false && "data",
    query.includeTotal === true && "total_count",
    query.name !== undefined && query.includeChildRegistrations === true && "child_registrations"
  )
})

/** @internal */
export const events = (query: Indexer.Query.GetEvents): Params => ({
  ...historyFilters(query),
  namespace: query.namespace,
  name: query.name,
  address: query.address,
  resolver: contract(query.resolver),
  contract_address: query.contract,
  registration_id: query.registrationId,
  from_block: query.fromBlock,
  to_block: query.toBlock,
  include: include(query.includeData !== false && "data", query.includeTotal === true && "total_count")
})

/** @internal */
export const search = (query: Indexer.Query.Search): Params => ({
  ...paging(query),
  q: query.query,
  match: query.match,
  namespace: query.namespace
})

/** @internal */
export const expiry = (query: Indexer.Query.GetNamesByExpiry): Params => ({
  ...paging(query),
  namespace: query.namespace,
  expires_after: seconds(query.expiresAfter),
  expires_before: seconds(query.expiresBefore),
  expires_window: query.windows === undefined ? undefined : Arr.map(query.windows, window),
  grace_ends_after: seconds(query.graceEndsAfter),
  grace_ends_before: seconds(query.graceEndsBefore),
  grace_ends_window: query.graceWindows === undefined ? undefined : Arr.map(query.graceWindows, window),
  authority: snakeList(query.authority),
  parent: query.parent,
  sort: query.sort === undefined ? undefined : sortKeys[query.sort],
  order: query.order
})

/**
 * A record key as the indexer takes it: `avatar` is `text:avatar`; `addr:60`, `text:url` and `contenthash` pass.
 *
 * @internal
 */
export const recordKey = (key: string): string => Str.includes(":")(key) || key === "contenthash" ? key : `text:${key}`

/** @internal */
export const records = (query: Indexer.Query.GetRecords): Params => ({
  ...snapshot(query),
  namespace: query.namespace,
  name: query.resolver === undefined ? undefined : query.name,
  keys: query.keys === undefined ? undefined : Arr.map(query.keys, recordKey),
  values: query.values,
  source: query.source,
  // The inventory is what a migration copies, and it is small, so it is always asked for.
  include: query.resolver === undefined ? ["inventory"] : undefined
})

/** @internal */
export const permissions = (query: Indexer.Query.GetPermissions): Params => ({
  ...paging(query),
  namespace: query.namespace,
  name: query.name,
  registration_id: query.registrationId,
  address: query.address,
  registry: contract(query.registry),
  include: include(query.includeLineage === true && "lineage", query.includeTotal === true && "total_count")
})

/** @internal */
export const lookup = (query: Indexer.Query.Lookup) => ({
  inputs: Arr.map(query.inputs, (input) => isAddress(input, { strict: false }) ? { address: input } : { name: input }),
  ...(query.namespace === undefined ? {} : { namespace: query.namespace }),
  ...(query.profile === undefined ? {} : { profile: query.profile })
})
