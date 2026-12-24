import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Str from "effect/String"
import type { Hex } from "viem"

import type * as Event from "../../../Event.ts"
import type * as IndexerModel from "../../../IndexerModel.ts"
import type * as Wire from "../wire/other.ts"
import { answerStatus, authority, big, camelize, contract, type Of, oneOf } from "./common.ts"
import { lookupRecord } from "./names.ts"

const eventTypes: ReadonlyArray<Event.Type> = [
  "registration",
  "renewal",
  "release",
  "expiry",
  "transfer",
  "authority",
  "resolver",
  "record",
  "primary_name",
  "permission",
  "subregistry",
  "migration",
  "reservation",
  "token",
  "contract"
]

/**
 * One event; `queried` fills in the name a query filtered by, which `/events` leaves out of its rows.
 *
 * @internal
 */
export const event = (wire: Of<typeof Wire.HistoryEvent>, queried?: string): IndexerModel.IndexedEvent => {
  const data = wire.data ?? null
  const action = data?.["action"]

  return {
    id: wire.id,
    // A type bigname adds later reads as a contract event: the vocabulary's catch-all.
    type: oneOf(eventTypes, wire.type) ?? "contract",
    // The action vocabulary grows with bigname; it is passed through as served.
    action: Predicate.isString(action) ? action as Event.Action : null,
    kind: wire.kind ?? null,
    name: wire.name ?? queried ?? null,
    namespace: wire.namespace ?? "ens",
    subject: oneOf(["name", "child"], wire.subject),
    registrationId: wire.registration_id ?? null,
    contract: wire.contract_address ?? null,
    blockNumber: big(wire.block_number),
    timestamp: wire.timestamp ?? null,
    transactionHash: wire.transaction_hash ?? null,
    logIndex: wire.log_index ?? null,
    data: data === null ? null : camelize(data) as Readonly<Record<string, unknown>>
  }
}

/** @internal */
export const records = (wire: Of<typeof Wire.NameRecords>): IndexerModel.IndexedRecords => {
  const answers: Record<string, IndexerModel.RecordAnswer> = {}
  const texts: Record<string, string> = {}
  const addresses: Record<string, string> = {}
  let contentHash: Hex | null = null

  for (const [key, answer] of Object.entries(wire.records ?? {})) {
    const value = answer.value ?? null
    answers[key] = {
      status: answerStatus(answer.status),
      value,
      reason: answer.failure_reason ?? answer.unsupported_reason ?? null
    }
    // A deleted record stays in bigname's inventory with an empty value: unset, as `Records.get` reads it.
    if (answer.status !== "ok" || value === null || value === "" || value === "0x") continue

    if (Str.startsWith("text:")(key)) texts[key.slice(5)] = value
    else if (Str.startsWith("addr:")(key)) addresses[key.slice(5)] = value
    else if (key === "contenthash" && Str.startsWith("0x")(value)) contentHash = value as Hex
  }
  const { inventory } = wire

  return {
    namespace: wire.namespace ?? "ens",
    resolver: contract(wire.resolver),
    texts,
    addresses,
    contentHash,
    answers,
    inventory: inventory === null || inventory === undefined ? null : {
      keys: inventory.known_keys ?? [],
      unsetKeys: inventory.unset_keys ?? [],
      unsupportedKeys: inventory.unsupported_keys ?? []
    }
  }
}

/** @internal */
export const primaryName = (wire: Of<typeof Wire.PrimaryName>): IndexerModel.IndexedPrimaryName => {
  const answers = Arr.flatMap(wire.answers ?? [], (answer): ReadonlyArray<IndexerModel.PrimaryNameAnswer> => {
    const source = oneOf(["indexed", "verified"], answer.source)

    return source === null ? [] : [{
      source,
      status: answerStatus(answer.status),
      name: answer.name ?? null,
      reason: answer.failure_reason ?? answer.unsupported_reason ?? null
    }]
  })
  // A verified answer wins; an indexed one counts when nothing was verified.
  const chosen = Option.getOrUndefined(
    Option.orElse(
      Arr.findFirst(answers, (answer) => answer.source === "verified" && answer.status === "ok"),
      () => Arr.findFirst(answers, (answer) => answer.source === "indexed" && answer.status === "ok")
    )
  )

  return {
    address: wire.address,
    coinType: BigInt(wire.coin_type),
    namespace: wire.namespace ?? "ens",
    name: chosen?.name ?? null,
    source: chosen?.source ?? null,
    answers
  }
}

/** @internal */
export const lookupResult = (wire: Of<typeof Wire.LookupResult>): IndexerModel.LookupResult => {
  const names = Arr.map(wire.records ?? [], lookupRecord)
  // A name input answers one `record`; an address input lists its names, the primary one marked.
  const record = wire.record === null || wire.record === undefined
    ? Option.getOrNull(Arr.findFirst(names, (row) => row.isPrimary === true))
    : lookupRecord(wire.record)

  return {
    input: wire.input.name ?? wire.input.address ?? "",
    kind: wire.kind === "address" ? "address" : "name",
    status: answerStatus(wire.status),
    name: record,
    names,
    hasMore: wire.page?.has_more ?? undefined,
    reason: wire.failure_reason ?? wire.unsupported_reason ?? null
  }
}

/** @internal */
export const permission = (wire: Of<typeof Wire.PermissionRow>): IndexerModel.PermissionRow => ({
  address: wire.address,
  name: wire.name ?? null,
  registrationId: wire.registration_id,
  powers: wire.powers,
  scope: wire.grant_scope.kind,
  relation: oneOf(["operator", "holder"], wire.grant_relation),
  wrapperState: oneOf(["wrapped", "emancipated", "locked"], wire.wrapper_state),
  lineage: wire.lineage === null || wire.lineage === undefined
    ? null
    : camelize(wire.lineage) as Readonly<Record<string, unknown>>
})

/** @internal */
export const registry = (wire: Of<typeof Wire.RegistryOverview>): IndexerModel.IndexedRegistry => ({
  chainId: wire.chain_id,
  address: wire.address,
  name: wire.name?.name ?? null,
  parent: contract(wire.parent_registry),
  createdAt: wire.created_at ?? null,
  createdBlockNumber: big(wire.created_block_number),
  createdTransactionHash: wire.created_transaction_hash ?? null,
  counts: wire.counts === null || wire.counts === undefined ? null : {
    labels: wire.counts.labels ?? null,
    roles: wire.counts.roles ?? null,
    events: wire.counts.events ?? null
  },
  referencedBy: Arr.map(wire.referenced_by?.data ?? [], (entry) => entry.name)
})

/** @internal */
export const resolver = (wire: Of<typeof Wire.ResolverOverview>): IndexerModel.IndexedResolver => ({
  chainId: wire.chain_id,
  address: wire.address,
  names: Arr.map(wire.bound_names?.data ?? [], (entry) => entry.name),
  cursor: wire.bound_names?.page?.next_cursor ?? null,
  hasMore: wire.bound_names?.page?.has_more ?? false,
  mirrors: contract(wire.mirror?.registry)
})

/** @internal */
export const resolverLink = (wire: Of<typeof Wire.ResolverLink>): IndexerModel.ResolverLink => ({
  name: wire.name ?? "",
  node: wire.namehash,
  recordId: wire.record_id,
  isDefault: wire.default,
  blockNumber: big(wire.link_event?.block_number),
  transactionHash: wire.link_event?.transaction_hash ?? null
})

/** @internal */
export const resolverRole = (wire: Of<typeof Wire.ResolverRole>): IndexerModel.ResolverRole => ({
  address: wire.address,
  name: wire.name ?? null,
  registrationId: wire.registration_id,
  powers: wire.powers,
  blockNumber: big(wire.grant_event?.block_number)
})

/** @internal */
export const roleHolderResolver = (wire: Of<typeof Wire.RoleHolderResolver>): IndexerModel.RoleHolderResolver => ({
  chainId: wire.chain_id,
  address: wire.address,
  grantCount: wire.grant_count,
  powers: wire.powers
})

/** @internal */
export const namespace = (wire: Of<typeof Wire.Namespace>): IndexerModel.NamespaceInfo => ({
  namespace: wire.namespace,
  capabilities: Object.fromEntries(
    Object.entries(wire.capabilities ?? {}).map(([feature, capability]) => [
      feature,
      oneOf(["full", "partial", "unsupported"], capability.completeness) ?? "unsupported"
    ])
  ),
  networks: Arr.map(wire.networks ?? [], (network) => {
    const protocol = authority(network.resolution?.protocol)

    return {
      network: network.network,
      chainId: network.chain_id ?? null,
      protocol: protocol === "ensV1" || protocol === "ensV2" ? protocol : null,
      sinceBlock: big(network.resolution?.since_block)
    }
  })
})

const opsStatus = (value: string | null | undefined): IndexerModel.ChainStatus["status"] =>
  oneOf(["ready", "degraded", "stale"], value) ?? "degraded"

/** @internal */
export const status = (wire: Of<typeof Wire.StatusData>, indexer: string): IndexerModel.IndexerStatus => ({
  status: opsStatus(wire.status),
  chains: Object.fromEntries(
    Object.entries(wire.chains).map(([chainId, chain]) => [Number(chainId), {
      status: opsStatus(chain.status),
      indexed: big(chain.indexed_block),
      latest: big(chain.latest_block),
      safe: big(chain.safe_block),
      finalized: big(chain.finalized_block),
      lagBlocks: chain.lag_blocks ?? null,
      lagSeconds: chain.lag_seconds ?? null
    }])
  ),
  indexer
})
