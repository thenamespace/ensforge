import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Str from "effect/String"
import { type Address, hexToBigInt, isAddressEqual } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Migration from "../../Migration.ts"
import { isOneOf, nonZero, sameAddress } from "../address.ts"
import { load } from "../name/load.ts"
import { type Parts, partsOf } from "../name/parts.ts"
import { RegistryStatus } from "../name/read.ts"
import { v2RenewsForV1 } from "../name/state.ts"
import { namesOf } from "../role/table.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { decode, has } from "../wrapper/fuses.ts"
import { blockersOf, isWrapperOutOfSync } from "./blockers.ts"
import type { Inspection } from "./model.ts"
import { childExpiry, isEmancipatedChild, isLocked, ownerRoles, routeOf } from "./route.ts"
import { isCertifiedWrapperRegistry } from "./wrapperRegistry.ts"

// What happens to the resolver, given the caller's choice and the name's current resolver.
const resolverPlanOf = (
  choice: Migration.ResolverChoice | undefined,
  facts: {
    readonly resolver: Address | null
    readonly publicResolver: boolean
    readonly listed: boolean
    readonly lockedResolver: boolean
  }
): Migration.ResolverPlan => {
  // `cannotSetResolver`: the controller keeps the ENSv1 resolver, or swaps a public one for PublicResolverV2.
  if (facts.lockedResolver) {
    if (facts.resolver === null) return "none"

    return facts.listed ? "public-v2" : "keep"
  }
  if (choice === "new" || choice === "owned" || choice === "keep") return choice
  if (choice !== undefined) return "address"
  if (facts.resolver === null) return "none"

  // Custom resolvers (gateways, wildcards, their own permissions) stay; public ones would freeze.
  return facts.publicResolver ? "new" : "keep"
}

/**
 * Reads what migrating `name` involves in batched rounds: its route, its blockers (for `account`, when given), the
 * token holder, the resolver plan for `resolver`, and its ENSv2 state after migrating.
 *
 * @internal
 */
export const inspectMigration = Effect.fnUntraced(function*(
  reader: Reader,
  name: string | Parts,
  options: { readonly account?: Address | undefined; readonly resolver?: Migration.ResolverChoice | undefined }
): Effect.fn.Return<Inspection, EnsforgeError.EnsforgeError> {
  const parts = typeof name === "string" ? partsOf(name) : name
  const loaded = yield* load(reader, parts)
  const { kind, state, data } = loaded
  const v1 = data.v1
  const fuses = v1?.wrapper.fuses ?? 0
  // Only a wrapped name's fuses guard its token: an unwrapped one keeps stale NameWrapper data.
  const tokenFuses = kind === "v1-wrapped" ? fuses : 0
  const labels = Str.split(".")(parts.name)

  const unmigratable = (status: Migration.Status["status"], blockers: ReadonlyArray<Migration.Blocker> = []) => ({
    status: {
      name: parts.name,
      status,
      route: null,
      blockers,
      owner: null,
      manager: null,
      fuses: null,
      expiry: null,
      reservationExpiry: null,
      resolver: { current: null, plan: "none" },
      after: { registry: null, subregistry: null, expiry: null, roles: [] }
    } satisfies Migration.Status,
    loaded,
    parts,
    node: parts.node,
    fuses,
    locked: false,
    emancipated: isEmancipatedChild(fuses),
    holder: null,
    publicResolver: false,
    depth: Math.max(0, labels.length - 2),
    inGrace: false
  })
  if (kind === "v2-migrated") return unmigratable("migrated")
  if (kind !== "v1-unwrapped" && kind !== "v1-wrapped") return unmigratable("not-required")

  const v1Contracts = reader.ens.deployment.v1?.contracts
  const v2 = reader.ens.deployment.v2
  if (v1Contracts === undefined || v2 === undefined) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({ feature: "ENSv2 migration" }),
      ...reader.context
    })
  }
  if (labels.at(-1) !== "eth") return unmigratable("blocked", ["not-eth"])

  const route = routeOf(kind, parts.isEth2ld, tokenFuses)
  const unwrapped = route === "unwrapped"
  const owner = unwrapped ? state.registrant : nonZero(v1?.wrapper.owner)
  const token = unwrapped
    ? { address: v1Contracts.baseRegistrar, id: hexToBigInt(parts.labelhash) }
    : { address: v1Contracts.nameWrapper, id: hexToBigInt(parts.node) }
  const resolver = state.resolver
  const account = options.account

  const reads = yield* Effect.all({
    approved: readContractOrUndefined(reader, {
      address: token.address,
      abi: Abis.shared.erc721,
      functionName: "getApproved",
      args: [token.id]
    }),
    operator: account === undefined || owner === null
      ? Effect.undefined
      : readContractOrUndefined(reader, {
        address: token.address,
        abi: Abis.shared.erc721,
        functionName: "isApprovedForAll",
        args: [owner, account]
      }),
    listed: resolver === null
      ? Effect.succeed(false)
      : Effect.map(
        readContractOrUndefined(reader, {
          address: v2.migration.publicResolverSet,
          abi: Abis.v2.permissionedAddressSet,
          functionName: "includes",
          args: [resolver]
        }),
        (included) => included === true
      ),
    // The child's transfer into its parent's registry cannot be undone: it must be the one the parent's migration
    // created (M28).
    certified: route === "locked-child" && data.v2 !== undefined
      ? isCertifiedWrapperRegistry(reader, labels.slice(1).join("."), data.v2.registry)
      : Effect.undefined
  }, { concurrency: "unbounded" })

  const approved = nonZero(reads.approved)
  const locked = (route === "wrapped-locked" || route === "locked-child") && isLocked(tokenFuses)
  const lockedSetter = locked && has(tokenFuses, "cannotSetResolver")
  const publicResolver = resolver !== null && (reads.listed || isOneOf(resolver, [
    v1Contracts.publicResolver,
    ...(reader.ens.deployment.v1?.legacyPublicResolvers ?? []),
    ...(reader.ens.deployment.v1?.frozenPublicResolvers ?? [])
  ]))
  const plan = resolverPlanOf(options.resolver, {
    resolver,
    publicResolver,
    listed: reads.listed,
    lockedResolver: lockedSetter
  })
  // ENSv2 holds a `.eth` name's reservation, which its migration claims. A locked child reserves nothing: its parent's
  // WrapperRegistry takes it while the NameWrapper holds it.
  const reservation = data.v2 !== undefined && data.v2.state.status === RegistryStatus.reserved ? data.v2 : undefined

  const blockers = blockersOf({
    route,
    encodedLabel: parts.encodedLabel,
    status: state.status,
    fuses: tokenFuses,
    wrapperOutOfSync: isWrapperOutOfSync(data, v1Contracts.nameWrapper),
    authorized: account === undefined || owner === null
      ? undefined
      : isAddressEqual(owner, account) || reads.operator === true || sameAddress(approved, account),
    approved,
    parent: route !== "locked-child"
      ? undefined
      : data.v2 === undefined
      ? "missing"
      : reads.certified === true
      ? "certified"
      : "uncertified",
    reserved: reservation !== undefined,
    renewable: data.v2 !== undefined && v2RenewsForV1(data.now, data.v2),
    lockedResolver: plan === "keep" && lockedSetter && !reads.listed && resolver !== null
      && options.resolver !== "keep"
  })
  const registrant = state.registrant

  return {
    loaded,
    parts,
    node: parts.node,
    fuses,
    locked,
    emancipated: isEmancipatedChild(fuses),
    holder: owner,
    publicResolver,
    depth: labels.length - 2,
    inGrace: state.status === "grace",
    status: {
      name: parts.name,
      status: blockers.length === 0 ? "eligible" : "blocked",
      route,
      blockers,
      owner,
      manager: unwrapped && v1 !== undefined && registrant !== null && nonZero(v1.registryOwner) !== null
          && !isAddressEqual(v1.registryOwner, registrant)
        ? v1.registryOwner
        : null,
      fuses: kind === "v1-wrapped" ? decode(fuses) : null,
      expiry: state.expiry,
      reservationExpiry: reservation?.state.expiry ?? null,
      resolver: { current: resolver, plan },
      after: {
        registry: data.v2?.registry ?? null,
        subregistry: locked ? "wrapper-registry" : null,
        expiry: route === "locked-child"
          ? childExpiry(tokenFuses, v1?.wrapper.expiry ?? BigInt(0))
          : (reservation?.state.expiry ?? null),
        roles: route === null ? [] : namesOf(ownerRoles(route, tokenFuses), "registry")
      }
    }
  }
})
