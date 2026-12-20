import * as Schema from "effect/Schema"

import { Address, ContractRef, Decimal, Hex, Int, optional } from "./common.ts"

// The name shapes of bigname's REST API: names, subnames, a name's names by address, and a name's records as the
// name routes embed them.

/** @internal */
export const WrapperFuses = Schema.Struct({ fuses: Int }).annotate({ identifier: "WrapperFuses" })

/** @internal */
export const EnsV1 = Schema.Struct({
  resolver: optional(ContractRef),
  expires_at: optional(Decimal),
  wrapper_state: optional(Schema.String),
  wrapper_expires_at: optional(Decimal),
  wrapper_fuses: optional(WrapperFuses)
}).annotate({ identifier: "EnsV1" })

const nameFields = {
  name: Schema.String,
  display_name: optional(Schema.String),
  namespace: optional(Schema.String),
  namehash: Hex,
  status: optional(Schema.String),
  authority: optional(Schema.String),
  owner: optional(Address),
  manager: optional(Address),
  registered_at: optional(Decimal),
  created_at: optional(Decimal),
  expires_at: optional(Decimal),
  grace_ends_at: optional(Decimal),
  expires_at_reason: optional(Schema.String),
  ens_v1: optional(EnsV1)
}

/** @internal */
export const SearchName = Schema.Struct({
  ...nameFields,
  expires_window_index: optional(Int),
  grace_ends_window_index: optional(Int)
}).annotate({ identifier: "SearchName" })

/** @internal */
export const RecordGroups = Schema.Struct({
  texts: optional(Schema.Record(Schema.String, Schema.NullOr(Schema.String))),
  addresses: optional(Schema.Record(Schema.String, Schema.NullOr(Schema.String))),
  contenthash: optional(Hex),
  name: optional(Schema.String),
  seen_texts: optional(Schema.Array(Schema.String)),
  seen_addresses: optional(Schema.Array(Schema.String))
}).annotate({ identifier: "RecordGroups" })

const detailFields = {
  ...nameFields,
  chain_id: optional(Int),
  registration_id: optional(Schema.String),
  token_id: optional(Decimal),
  resolver: optional(ContractRef),
  subregistry: optional(ContractRef),
  primary_address: optional(Address),
  migrated_at: optional(Decimal),
  unresolvable_reason: optional(Schema.String),
  records: optional(RecordGroups)
}

/** @internal */
export const NameRecord = Schema.Struct({
  ...detailFields,
  canonical_name: optional(Schema.String),
  record_count: optional(Int),
  subname_count: optional(Int)
}).annotate({ identifier: "NameRecord" })

/** @internal */
export const LookupRecord = Schema.Struct({ ...detailFields, is_primary: optional(Schema.Boolean) }).annotate({
  identifier: "LookupRecord"
})

/** @internal */
export const AddressName = Schema.Struct({
  ...nameFields,
  relations: optional(Schema.Array(Schema.String)),
  is_primary: optional(Schema.Boolean),
  migrated_at: optional(Decimal),
  record_count: optional(Int),
  subname_count: optional(Int)
}).annotate({ identifier: "AddressName" })

const subnameFields = {
  ...nameFields,
  labelhash: optional(Hex),
  subname_count: optional(Int),
  subregistry: optional(ContractRef)
}

/** @internal */
export const Subname = Schema.Struct(subnameFields).annotate({ identifier: "Subname" })

/** @internal */
export const RegistryLabel = Schema.Struct({ ...subnameFields, role_holder_count: optional(Int) }).annotate({
  identifier: "RegistryLabel"
})
