import type * as Deployments from "@ensforge/contracts/Deployments"
import { hexToBigInt, isAddressEqual, maxUint64 } from "viem"

import type * as Name from "../../Name.ts"
import { nonZero } from "../address.ts"
import { type NameData, RegistryStatus, type V1Data, type V2Data } from "./read.ts"

/**
 * A name's state as ENS's registries hold it: `Name.State` without where it is served from or its ancestors.
 *
 * @internal
 */
export type RegistryState =
  & Omit<
    Name.State,
    "inheritedResolver" | "chainId" | "location" | "protocol" | "resolvesUntil"
  >
  & {
    readonly protocol: "v1" | "v2"
  }

type Fields = Omit<RegistryState, "name" | "kind" | "reachable">

// Whether migration retired the ENSv1 records to the Graveyard, directly or through a NameWrapper token.
const isMigrated = (v1: V1Data | undefined, deployment: Deployments.Profile): boolean => {
  const graveyard = deployment.v2?.migration.graveyard
  const nameWrapper = deployment.v1?.contracts.nameWrapper
  if (v1 === undefined || graveyard === undefined) return false
  if (isAddressEqual(v1.registryOwner, graveyard)) return true

  return nameWrapper !== undefined && isAddressEqual(v1.registryOwner, nameWrapper)
    && isAddressEqual(v1.wrapper.owner, graveyard)
}

/**
 * Which protocol holds a name, and how:
 *
 * - ENSv2 `REGISTERED`, or `AVAILABLE` with a latest owner (expired, maybe in grace): ENSv2.
 * - ENSv2 `RESERVED`: ENSv1 when ENSv1 has a record (a reservation before migration), else `v2-reserved`.
 * - No ENSv2 entry: ENSv1 decides. Migrated ENSv1 records never count.
 *
 * @internal
 */
export const classify = (data: NameData, deployment: Deployments.Profile): Name.Kind => {
  const migrated = isMigrated(data.v1, deployment)
  const state = data.v2?.state
  if (
    state !== undefined
    && (state.status === RegistryStatus.registered
      || (state.status === RegistryStatus.available && nonZero(state.latestOwner) !== null))
  ) {
    return migrated ? "v2-migrated" : "v2-native"
  }

  // ENSv1 has a record of the name when it has an owner or a `.eth` registration.
  const v1 = migrated ? undefined : data.v1
  const nameWrapper = deployment.v1?.contracts.nameWrapper
  if (
    v1 !== undefined && nameWrapper !== undefined
    && (nonZero(v1.registryOwner) !== null || (v1.registrar?.expiry ?? BigInt(0)) > BigInt(0))
  ) {
    return isAddressEqual(v1.registryOwner, nameWrapper) ? "v1-wrapped" : "v1-unwrapped"
  }

  return state?.status === RegistryStatus.reserved ? "v2-reserved" : "available"
}

// ENSv1 counts the last second of a window as inside it: the BaseRegistrar renews and withholds a name through
// `expiry + GRACE_PERIOD`, and the NameWrapper expires a token only once `expiry < now`. Registrar tokens still expire
// at `expiry`.
const v1Status = (now: bigint, expiry: bigint, gracePeriod: bigint | undefined): Name.Status => {
  if (gracePeriod === undefined) return now <= expiry ? "registered" : "expired"
  if (now < expiry) return "registered"

  return now <= expiry + gracePeriod ? "grace" : "expired"
}

const flags = (status: Name.Status, isEth2ld: boolean) => ({
  available: status === "available" || status === "expired",
  renewable: isEth2ld && (status === "registered" || status === "grace")
})

// contracts-v2's `.eth` rules for a label's ENSv2 entry. The ETHRegistrar registers a label once it is AVAILABLE and
// past grace; the ETHRenewerV1 renews an ENSv1 name only through the reservation ENSv2 holds for it, or within grace
// after that reservation lapsed.
const v2Registers = (now: bigint, v2: V2Data): boolean =>
  v2.state.status === RegistryStatus.available && now - v2.state.expiry >= (v2.gracePeriod ?? BigInt(0))

/** @internal */
export const v2RenewsForV1 = (now: bigint, v2: V2Data): boolean =>
  v2.state.status === RegistryStatus.reserved
  || (v2.state.status === RegistryStatus.available && nonZero(v2.state.latestOwner) === null
    && now - v2.state.expiry < (v2.gracePeriod ?? BigInt(0)))

const fromV2 = (data: NameData, v2: V2Data, kind: Name.Kind): Fields => {
  const { state } = v2
  const neverExpires = state.expiry === maxUint64
  const status: Name.Status = kind === "v2-reserved"
    ? "reserved"
    : neverExpires || data.now < state.expiry
    ? "registered"
    : v2.gracePeriod !== undefined && data.now < state.expiry + v2.gracePeriod
    ? "grace"
    : "expired"

  return {
    protocol: "v2",
    status,
    // An expired token has no holder, in grace too: `latestOwner` is history, not ownership.
    owner: status === "registered" ? nonZero(state.latestOwner) : null,
    manager: null,
    registrant: null,
    registry: v2.registry,
    subregistry: nonZero(v2.subregistry),
    resolver: nonZero(v2.resolver),
    expiry: neverExpires || state.expiry === BigInt(0) ? null : state.expiry,
    gracePeriodEnd: v2.gracePeriod === undefined || neverExpires ? null : state.expiry + v2.gracePeriod,
    tokenId: state.tokenId,
    resource: state.resource,
    ttl: null,
    wrapped: false,
    migrated: kind === "v2-migrated",
    ...(kind === "v2-reserved" ? { available: false, renewable: false } : flags(status, data.parts.isEth2ld))
  }
}

const fromV1 = (data: NameData, v1: V1Data, wrapped: boolean, v1Registers: boolean): Fields => {
  const { registrar } = v1
  const unwrapped2ld = !wrapped && registrar !== undefined
  const expiry = registrar !== undefined
    ? registrar.expiry
    : wrapped && v1.wrapper.expiry > BigInt(0)
    ? v1.wrapper.expiry
    : null
  const status: Name.Status = expiry === null || expiry === BigInt(0)
    ? nonZero(v1.registryOwner) === null ? "available" : "registered"
    // The NameWrapper drops the holder of an expired subname only once its parent gave up control: otherwise only
    // the fuses lapse, and the holder keeps the token and the name.
    : wrapped && registrar === undefined && nonZero(v1.wrapper.owner) !== null
    ? "registered"
    : v1Status(data.now, expiry, registrar?.gracePeriod)

  // Once ENSv2 exists its registrar can register a `.eth` label it holds no reservation for, and after the launch
  // ENSv1 `.eth` names renew only through that reservation. The launch retires only ENSv1's `.eth` registrar: parents
  // still create subnames in ENSv1.
  const own = v1Registers || !data.parts.isEth2ld
    ? flags(status, data.parts.isEth2ld)
    : { available: false, renewable: false }
  const v2 = data.parts.isEth2ld ? data.v2 : undefined

  return {
    protocol: "v1",
    status,
    owner: wrapped
      ? nonZero(v1.wrapper.owner)
      : unwrapped2ld
      ? nonZero(registrar.registrant)
      : nonZero(v1.registryOwner),
    manager: wrapped ? null : nonZero(v1.registryOwner),
    registrant: unwrapped2ld ? nonZero(registrar.registrant) : null,
    registry: v1.registry,
    subregistry: null,
    resolver: nonZero(v1.resolver),
    expiry: expiry === BigInt(0) ? null : expiry,
    gracePeriodEnd: registrar === undefined || registrar.expiry === BigInt(0)
      ? null
      : registrar.expiry + registrar.gracePeriod,
    tokenId: wrapped ? hexToBigInt(data.parts.node) : unwrapped2ld ? hexToBigInt(data.parts.labelhash) : null,
    resource: null,
    ttl: v1.ttl,
    wrapped,
    migrated: false,
    available: own.available || (v2 !== undefined && v2Registers(data.now, v2)),
    renewable: own.renewable || (v2 !== undefined && v2RenewsForV1(data.now, v2))
  }
}

// A migrated parent's WrapperRegistry refuses a child it holds as "migratable", one the NameWrapper still records as
// emancipated, and answers its resolver with the ENSv1 bridge until it migrates. Which children count depends on the
// implementation: contracts-v2 v2.0.2 (`b3f3a9c`) also counts an abandoned child, its holder unwrapped and its
// registry owner cleared, until its NameWrapper expiry passes. The resolver it answers says which rule it runs.
/** @internal */
export const awaitsMigration = (data: NameData, deployment: Deployments.Profile): boolean => {
  const bridge = deployment.v2?.migration.ensV1Resolver
  const v2 = data.v2

  return bridge !== undefined && v2 !== undefined && v2.state.status === RegistryStatus.available
    && v2.resolver !== undefined && isAddressEqual(v2.resolver, bridge)
}

// A registry row whose owner was cleared still exists and keeps its resolver: ENSv1 serves its records.
const unregistered = (data: NameData, migrated: boolean, deployment: Deployments.Profile): Fields => ({
  protocol: data.v2 !== undefined || data.v1 === undefined ? "v2" : "v1",
  status: "available",
  owner: null,
  manager: null,
  registrant: null,
  registry: data.v2?.registry ?? data.v1?.registry ?? null,
  subregistry: null,
  resolver: migrated || data.v1 === undefined ? null : nonZero(data.v1.resolver),
  expiry: null,
  gracePeriodEnd: null,
  tokenId: null,
  resource: null,
  ttl: null,
  wrapped: false,
  migrated: false,
  available: !awaitsMigration(data, deployment),
  renewable: false
})

/**
 * The state of a classified name in ENS's registries.
 *
 * @internal
 */
export const toRegistryState = (data: NameData, kind: Name.Kind, deployment: Deployments.Profile): RegistryState => {
  // ENSv2 resolves an ENSv1 name only through a resolver that reads ENSv1, and resolution walks the ancestors, so a
  // child of an unreachable parent is unreachable too. ENSv2 looks labels up by text: for a label known only by its
  // hash that the parent registry reserved, the reservation's resolver (the ENSv1 bridge) answers.
  const onV1 = kind === "v1-unwrapped" || kind === "v1-wrapped"
  const reachable = !onV1 || data.reachesV1 !== false
    || (data.parts.encodedLabel && data.v2?.state.status === RegistryStatus.reserved)
  // A legacy ENSv1 deployment no longer registers or renews `.eth` names: ENSv2 has launched.
  const v1Registers = deployment.v1?.status !== "legacy"
  const fields = (kind === "v2-native" || kind === "v2-migrated" || kind === "v2-reserved") && data.v2 !== undefined
    ? fromV2(data, data.v2, kind)
    : onV1 && data.v1 !== undefined
    ? fromV1(data, data.v1, kind === "v1-wrapped", v1Registers)
    : unregistered(data, isMigrated(data.v1, deployment), deployment)

  return { name: data.parts.name, kind, ...fields, reachable }
}

/**
 * The state of a name no registry holds, served by a parent's resolver or an L2 namespace.
 *
 * @internal
 */
export const toServedState = (state: RegistryState, kind: "offchain" | "wildcard" | "l2"): RegistryState => ({
  ...state,
  kind,
  status: "external",
  available: false,
  renewable: false
})
