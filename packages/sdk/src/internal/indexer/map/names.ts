import * as Arr from "effect/Array"
import * as Str from "effect/String"

import type * as IndexerModel from "../../../IndexerModel.ts"
import type * as Wire from "../wire/names.ts"
import { authority, contract, type Of, oneOf } from "./common.ts"

const ensV1 = (wire: Of<typeof Wire.EnsV1> | null | undefined): IndexerModel.EnsV1Facts | null =>
  wire === null || wire === undefined ? null : {
    resolver: contract(wire.resolver),
    expiresAt: wire.expires_at ?? null,
    wrapperState: oneOf(["wrapped", "emancipated", "locked", "lapsed", "unwrapped", "unknown"], wire.wrapper_state),
    wrapperExpiresAt: wire.wrapper_expires_at ?? null,
    wrapperFuses: wire.wrapper_fuses?.fuses ?? null
  }

/** @internal */
export const name = (wire: Of<typeof Wire.SearchName>): IndexerModel.IndexedName => ({
  name: wire.name,
  displayName: wire.display_name ?? wire.name,
  namespace: wire.namespace ?? "ens",
  node: wire.namehash,
  status: oneOf(["active", "expired", "released", "unregistered"], wire.status),
  authority: authority(wire.authority),
  owner: wire.owner ?? null,
  manager: wire.manager ?? null,
  registeredAt: wire.registered_at ?? null,
  createdAt: wire.created_at ?? null,
  expiresAt: wire.expires_at ?? null,
  graceEndsAt: wire.grace_ends_at ?? null,
  expiryReason: wire.expires_at_reason === null || wire.expires_at_reason === undefined
    ? null
    : oneOf(["noExpiry", "notSet", "released"], Str.snakeToCamel(wire.expires_at_reason)),
  ensV1: ensV1(wire.ens_v1)
})

// Cleared records (`null`) leave the values but keep their keys in `textKeys` and `coinTypes`.
const present = (values: Readonly<Record<string, string | null>> | null | undefined): Record<string, string> =>
  Object.fromEntries(
    Arr.filter(Object.entries(values ?? {}), (entry): entry is [string, string] => entry[1] !== null)
  )

const profile = (wire: Of<typeof Wire.RecordGroups> | null | undefined): IndexerModel.IndexedProfile | null =>
  wire === null || wire === undefined ? null : {
    texts: present(wire.texts),
    addresses: present(wire.addresses),
    contentHash: wire.contenthash ?? null,
    name: wire.name ?? null,
    textKeys: wire.seen_texts ?? Object.keys(wire.texts ?? {}),
    coinTypes: wire.seen_addresses ?? Object.keys(wire.addresses ?? {})
  }

const detailOf = (
  wire: Of<typeof Wire.LookupRecord> & { readonly canonical_name?: string | null | undefined }
): Omit<IndexerModel.IndexedNameDetail, "recordCount" | "subnameCount"> => ({
  ...name(wire),
  chainId: wire.chain_id ?? null,
  registrationId: wire.registration_id ?? null,
  tokenId: wire.token_id ?? null,
  resolver: contract(wire.resolver),
  subregistry: contract(wire.subregistry),
  primaryAddress: wire.primary_address ?? null,
  migratedAt: wire.migrated_at ?? null,
  canonicalName: wire.canonical_name ?? null,
  unresolvableReason: wire.unresolvable_reason ?? null,
  records: profile(wire.records)
})

/** @internal */
export const detail = (wire: Of<typeof Wire.NameRecord>): IndexerModel.IndexedNameDetail => ({
  ...detailOf(wire),
  recordCount: wire.record_count ?? null,
  subnameCount: wire.subname_count ?? null
})

/** @internal */
export const lookupRecord = (
  wire: Of<typeof Wire.LookupRecord>
): IndexerModel.IndexedNameDetail & { readonly isPrimary: boolean | null } => ({
  ...detailOf(wire),
  recordCount: null,
  subnameCount: null,
  isPrimary: wire.is_primary ?? null
})

/** @internal */
export const addressName = (wire: Of<typeof Wire.AddressName>): IndexerModel.AddressName => ({
  ...name(wire),
  relations: Arr.flatMap(wire.relations ?? [], (relation) => {
    const known = oneOf(["owner", "manager", "roleHolder", "resolvesTo", "formerOwner"], Str.snakeToCamel(relation))

    return known === null ? [] : [known]
  }),
  isPrimary: wire.is_primary ?? false,
  migratedAt: wire.migrated_at ?? null,
  recordCount: wire.record_count ?? null,
  subnameCount: wire.subname_count ?? null
})

/** @internal */
export const subname = (wire: Of<typeof Wire.Subname>): IndexerModel.Subname => ({
  ...name(wire),
  labelhash: wire.labelhash ?? null,
  subnameCount: wire.subname_count ?? null,
  subregistry: contract(wire.subregistry)
})

/** @internal */
export const registryLabel = (wire: Of<typeof Wire.RegistryLabel>): IndexerModel.RegistryLabel => ({
  ...subname(wire),
  roleHolderCount: wire.role_holder_count ?? null
})

/** @internal */
export const expiringName = (wire: Of<typeof Wire.SearchName>): IndexerModel.ExpiringName => ({
  ...name(wire),
  windowIndex: wire.expires_window_index ?? wire.grace_ends_window_index ?? null
})
