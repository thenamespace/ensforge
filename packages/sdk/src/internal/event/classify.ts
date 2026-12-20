import type * as Deployments from "@ensforge/contracts/Deployments"
import * as Arr from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import { type Address, type Hex, isAddress, isAddressEqual, isHex } from "viem"

import type * as Event from "../../Event.ts"
import { isOneOf } from "../address.ts"
import { dnsDecode } from "../name/dns.ts"

/**
 * What an event did, in the indexer's terms.
 *
 * @internal
 */
export interface Category {
  readonly type: Event.Type
  readonly action: Event.Action
}

const category = (type: Event.Type, action: Event.Action): Category => ({ type, action })

const record = category("record", "record_changed")
const permission = category("permission", "permission_changed")

// `Transfer` and migrations are decided from the arguments, in `categorize`.
const categories: Readonly<Record<string, Category>> = {
  NewOwner: category("authority", "authority_changed"),
  NewResolver: category("resolver", "resolver_changed"),
  ApprovalForAll: category("permission", "operator_approval_changed"),
  NameRegistered: category("registration", "registration_granted"),
  NameRenewed: category("renewal", "registration_renewed"),
  NameMigrated: category("migration", "migration_applied"),
  NameWrapped: category("token", "name_wrapped"),
  NameUnwrapped: category("token", "name_unwrapped"),
  FusesSet: permission,
  ExpiryExtended: category("expiry", "expiry_changed"),
  TransferSingle: category("transfer", "token_transferred"),
  TransferBatch: category("transfer", "token_transferred"),
  AddrChanged: record,
  AddressChanged: record,
  TextChanged: record,
  ContenthashChanged: record,
  ContentChanged: record,
  ABIChanged: record,
  InterfaceChanged: record,
  NameChanged: record,
  PubkeyChanged: record,
  DataChanged: record,
  VersionChanged: category("record", "record_version_changed"),
  Approved: permission,
  ReverseClaimed: category("primary_name", "reverse_claimed"),
  NameForAddrChanged: category("primary_name", "primary_name_recorded"),
  Claim: category("registration", "registration_granted"),
  LabelRegistered: category("registration", "registration_granted"),
  LabelReserved: category("reservation", "registration_reserved"),
  LabelUnregistered: category("release", "registration_released"),
  ExpiryUpdated: category("expiry", "expiry_changed"),
  SubregistryUpdated: category("subregistry", "subregistry_changed"),
  ResolverUpdated: category("resolver", "resolver_changed"),
  TokenRegenerated: category("token", "token_regenerated"),
  ParentUpdated: category("contract", "registry_parent_changed"),
  RegistryCreated: category("contract", "registry_created"),
  EACRolesChanged: permission,
  Upgraded: category("contract", "contract_upgraded"),
  AddressUpdated: record,
  TextUpdated: record,
  ContenthashUpdated: record,
  ABIUpdated: record,
  InterfaceUpdated: record,
  NameUpdated: record,
  DataUpdated: record,
  Linked: category("record", "resolver_record_linked"),
  Cleared: category("record", "record_version_changed")
}

// Events only ENSv2 contracts emit: they mark an unknown emitter, such as a user registry, as ENSv2.
const v2Events: ReadonlySet<string> = new Set([
  "LabelRegistered",
  "LabelReserved",
  "LabelUnregistered",
  "ExpiryUpdated",
  "SubregistryUpdated",
  "ResolverUpdated",
  "TokenRegenerated",
  "ParentUpdated",
  "RegistryCreated",
  "EACRolesChanged",
  "Upgraded",
  "AddressUpdated",
  "TextUpdated",
  "ContenthashUpdated",
  "ABIUpdated",
  "InterfaceUpdated",
  "NameUpdated",
  "DataUpdated",
  "Linked",
  "Cleared"
])

/**
 * The deployment's ENS contracts, to classify events by their emitter.
 *
 * @internal
 */
export interface KnownContracts {
  readonly v1: ReadonlyArray<Address>
  readonly v2: ReadonlyArray<Address>
  readonly graveyard: Address | undefined
  readonly migrationControllers: ReadonlyArray<Address>
  /** Registries whose labels sit under a known suffix: `.eth`, or the top-level names. */
  readonly suffixes: ReadonlyArray<{ readonly registry: Address; readonly suffix: string }>
}

/** @internal */
export const knownContracts = (deployment: Deployments.Profile): KnownContracts => {
  const { v1, v2 } = deployment
  // `Object.values` keeps the optional contracts a deployment leaves out as `undefined`, which the filter drops.
  const addresses = (...groups: ReadonlyArray<object | ReadonlyArray<Address> | undefined>) =>
    Arr.filter(Arr.flatMap(groups, (group) => Object.values(group ?? {})), Predicate.isString) as Array<Address>

  return {
    v1: addresses(v1?.contracts, v1?.legacyPublicResolvers, v1?.frozenPublicResolvers),
    v2: addresses(v2?.contracts, v2?.migration),
    graveyard: v2?.migration.graveyard,
    migrationControllers: Arr.filter(
      [v2?.migration.unlockedMigrationController, v2?.migration.lockedMigrationController],
      Predicate.isNotUndefined
    ),
    suffixes: v2 === undefined ? [] : [
      { registry: v2.contracts.ethRegistry, suffix: ".eth" },
      { registry: v2.contracts.rootRegistry, suffix: "" }
    ]
  }
}

const isKnown = (addresses: ReadonlyArray<Address>, u: unknown): boolean =>
  Predicate.isString(u) && isAddress(u, { strict: false }) && isOneOf(u, addresses)

/**
 * The category of a decoded event, or `undefined` for events ensforge does not report.
 *
 * @internal
 */
export const categorize = (
  known: KnownContracts,
  eventName: string,
  args: Readonly<Record<string, unknown>>
): Category | undefined => {
  // A transfer to the Graveyard is the ENSv1 side of a migration, a registration by a migration controller its ENSv2
  // side.
  const to = args["owner"] ?? args["to"]
  if (known.graveyard !== undefined && isKnown([known.graveyard], to)) {
    return category("migration", "migration_applied")
  }
  if (eventName === "LabelRegistered" && isKnown(known.migrationControllers, args["sender"])) {
    return category("migration", "migration_applied")
  }
  if (eventName === "Transfer") {
    return "node" in args ? category("authority", "authority_changed") : category("transfer", "token_transferred")
  }

  return categories[eventName]
}

/**
 * The protocol of an event: by its emitter when ensforge knows it, else by the event itself.
 *
 * @internal
 */
export const protocolOf = (known: KnownContracts, eventName: string, contract: Address): "v1" | "v2" | null => {
  if (isOneOf(contract, known.v1)) return "v1"
  if (isOneOf(contract, known.v2) || v2Events.has(eventName)) return "v2"

  return null
}

const decodedName = (encoded: unknown): string | null => isHex(encoded) ? Result.getOrNull(dnsDecode(encoded)) : null

/**
 * The name an event spells out itself, when it does.
 *
 * @internal
 */
export const nameOf = (
  known: KnownContracts,
  eventName: string,
  contract: Address,
  args: Readonly<Record<string, unknown>>
): string | null => {
  const label = Predicate.isString(args["label"]) ? args["label"] : undefined
  switch (eventName) {
    case "LabelRegistered":
    case "LabelReserved": {
      const entry = known.suffixes.find(({ registry }) => isAddressEqual(registry, contract))

      return label === undefined || entry === undefined ? null : `${label}${entry.suffix}`
    }
    case "NameRegistered":
    case "NameRenewed": {
      // The ENSv2 registrar and the newer ENSv1 controllers spell the `.eth` label as `label`; the oldest controllers
      // spell it as `name` and index its hash as `label`.
      const plain = Predicate.isString(args["name"]) ? args["name"] : label

      return plain === undefined ? null : `${plain}.eth`
    }
    case "NameWrapped":
    case "Linked":
      return decodedName(args["name"])
    case "Claim":
      return decodedName(args["dnsname"] ?? args["name"])
    default:
      return null
  }
}

/**
 * The ENS node a node-keyed event names.
 *
 * @internal
 */
export const nodeOf = (args: Readonly<Record<string, unknown>>): Hex | null => {
  const node = args["node"]

  return isHex(node) && node.length === 66 ? node : null
}
