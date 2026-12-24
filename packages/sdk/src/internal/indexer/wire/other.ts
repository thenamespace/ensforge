import * as Schema from "effect/Schema"

import { Address, ContractRef, Decimal, Hex, Int, optional, Page } from "./common.ts"
import { LookupRecord, NameRecord } from "./names.ts"

// The other shapes of bigname's REST API: history, records, primary names, lookups, permissions, registries,
// resolvers, namespaces and status.

/** @internal */
export const HistoryEvent = Schema.Struct({
  id: Schema.String,
  type: Schema.String,
  // `/events` leaves it out of rows filtered by name.
  name: optional(Schema.String),
  namespace: optional(Schema.String),
  subject: optional(Schema.String),
  kind: optional(Schema.String),
  registration_id: optional(Schema.String),
  contract_address: optional(Address),
  block_number: optional(Int),
  timestamp: optional(Decimal),
  transaction_hash: optional(Hex),
  log_index: optional(Int),
  data: optional(Schema.Record(Schema.String, Schema.Unknown))
}).annotate({ identifier: "HistoryEvent" })

/** @internal */
export const RecordAnswer = Schema.Struct({
  status: Schema.String,
  value: optional(Schema.String),
  failure_reason: optional(Schema.String),
  unsupported_reason: optional(Schema.String)
}).annotate({ identifier: "RecordAnswer" })

/** @internal */
export const RecordInventory = Schema.Struct({
  known_keys: optional(Schema.Array(Schema.String)),
  unset_keys: optional(Schema.Array(Schema.String)),
  unsupported_keys: optional(Schema.Array(Schema.String))
}).annotate({ identifier: "RecordInventory" })

/** @internal */
export const NameRecords = Schema.Struct({
  namespace: optional(Schema.String),
  resolver: optional(ContractRef),
  records: optional(Schema.Record(Schema.String, RecordAnswer)),
  inventory: optional(RecordInventory)
}).annotate({ identifier: "NameRecords" })

/** @internal */
export const PrimaryNameAnswer = Schema.Struct({
  source: Schema.String,
  status: Schema.String,
  name: optional(Schema.String),
  failure_reason: optional(Schema.String),
  unsupported_reason: optional(Schema.String)
}).annotate({ identifier: "PrimaryNameAnswer" })

/** @internal */
export const PrimaryName = Schema.Struct({
  address: Address,
  coin_type: Int,
  namespace: optional(Schema.String),
  answers: optional(Schema.Array(PrimaryNameAnswer))
}).annotate({ identifier: "PrimaryName" })

/** @internal */
export const LookupResultInput = Schema.Struct({ name: optional(Schema.String), address: optional(Schema.String) })
  .annotate({ identifier: "LookupResultInput" })

/** @internal */
export const LookupResult = Schema.Struct({
  input: LookupResultInput,
  kind: Schema.String,
  status: Schema.String,
  record: optional(LookupRecord),
  records: optional(Schema.Array(LookupRecord)),
  page: optional(Page),
  failure_reason: optional(Schema.String),
  unsupported_reason: optional(Schema.String)
}).annotate({ identifier: "LookupResult" })

/** @internal */
export const GrantScope = Schema.Struct({ kind: Schema.String }).annotate({ identifier: "GrantScope" })

/** @internal */
export const PermissionRow = Schema.Struct({
  address: Address,
  name: optional(Schema.String),
  registration_id: Schema.String,
  powers: Schema.Array(Schema.String),
  grant_scope: GrantScope,
  grant_relation: optional(Schema.String),
  wrapper_state: optional(Schema.String),
  lineage: optional(Schema.Record(Schema.String, Schema.Unknown))
}).annotate({ identifier: "PermissionRow" })

/** @internal */
export const RegistryName = Schema.Struct({ name: Schema.String }).annotate({ identifier: "RegistryName" })

/** @internal */
export const RegistryCounts = Schema.Struct({ labels: optional(Int), roles: optional(Int), events: optional(Int) })
  .annotate({ identifier: "RegistryCounts" })

/** @internal */
export const ReferencedBy = Schema.Struct({ data: Schema.Array(RegistryName) }).annotate({ identifier: "ReferencedBy" })

/** @internal */
export const RegistryOverview = Schema.Struct({
  chain_id: Int,
  address: Address,
  name: optional(RegistryName),
  parent_registry: optional(ContractRef),
  created_at: optional(Decimal),
  created_block_number: optional(Int),
  created_transaction_hash: optional(Hex),
  counts: optional(RegistryCounts),
  referenced_by: optional(ReferencedBy)
}).annotate({ identifier: "RegistryOverview" })

/** @internal */
export const BoundNames = Schema.Struct({ data: Schema.Array(NameRecord), page: optional(Page) }).annotate({
  identifier: "BoundNames"
})

/** @internal */
export const ResolverMirror = Schema.Struct({ registry: ContractRef }).annotate({ identifier: "ResolverMirror" })

/** @internal */
export const ResolverOverview = Schema.Struct({
  chain_id: Int,
  address: Address,
  bound_names: optional(BoundNames),
  mirror: optional(ResolverMirror)
}).annotate({ identifier: "ResolverOverview" })

/** @internal */
export const LinkEvent = Schema.Struct({ block_number: optional(Int), transaction_hash: optional(Hex) }).annotate({
  identifier: "LinkEvent"
})

/** @internal */
export const ResolverLink = Schema.Struct({
  name: optional(Schema.String),
  namehash: Hex,
  record_id: Schema.String,
  default: Schema.Boolean,
  link_event: optional(LinkEvent)
}).annotate({ identifier: "ResolverLink" })

/** @internal */
export const GrantEvent = Schema.Struct({ block_number: optional(Int) }).annotate({ identifier: "GrantEvent" })

/** @internal */
export const ResolverRole = Schema.Struct({
  address: Address,
  name: optional(Schema.String),
  registration_id: Schema.String,
  powers: Schema.Array(Schema.String),
  grant_event: optional(GrantEvent)
}).annotate({ identifier: "ResolverRole" })

/** @internal */
export const RoleHolderResolver = Schema.Struct({
  chain_id: Int,
  address: Address,
  grant_count: Int,
  powers: Schema.Array(Schema.String)
}).annotate({ identifier: "RoleHolderResolver" })

/** @internal */
export const NamespaceCapability = Schema.Struct({ completeness: Schema.String }).annotate({
  identifier: "NamespaceCapability"
})

/** @internal */
export const NamespaceResolution = Schema.Struct({ protocol: Schema.String, since_block: optional(Int) }).annotate({
  identifier: "NamespaceResolution"
})

/** @internal */
export const NamespaceNetwork = Schema.Struct({
  network: Schema.String,
  chain_id: optional(Int),
  resolution: optional(NamespaceResolution)
}).annotate({ identifier: "NamespaceNetwork" })

/** @internal */
export const Namespace = Schema.Struct({
  namespace: Schema.String,
  capabilities: optional(Schema.Record(Schema.String, NamespaceCapability)),
  networks: optional(Schema.Array(NamespaceNetwork))
}).annotate({ identifier: "Namespace" })

/** @internal */
export const ChainStatus = Schema.Struct({
  status: optional(Schema.String),
  indexed_block: optional(Int),
  latest_block: optional(Int),
  safe_block: optional(Int),
  finalized_block: optional(Int),
  lag_blocks: optional(Int),
  lag_seconds: optional(Int)
}).annotate({ identifier: "ChainStatus" })

/** @internal */
export const StatusData = Schema.Struct({
  status: Schema.String,
  chains: Schema.Record(Schema.String, ChainStatus)
}).annotate({ identifier: "StatusData" })
