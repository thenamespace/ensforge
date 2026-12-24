import * as Fuses from "@ensforge/contracts/Fuses"
import * as Roles from "@ensforge/contracts/Roles"
import * as Option from "effect/Option"
import type { Address } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import { nonZero, sameAddress } from "../address.ts"
import type { V1Data } from "../name/read.ts"
import type { Facts } from "./facts.ts"
import { evaluateRecord, type RecordOperation } from "./records.ts"

/**
 * A change to the name itself, checked against the registry or NameWrapper that holds it.
 *
 * - `setResolver`, `setTtl`, `transfer`: the name's own resolver, TTL and holder.
 * - `clearRecord`: its holder clears its owner, resolver and TTL (ENSv1 `setRecord(node, 0, 0, 0)`).
 * - `manageSubnames`: its holder writes its children's records from the parent side (ENSv1 `setSubnode*`). Whether
 *   the NameWrapper lets a wrapped parent reach a given child is `parentReach`.
 * - `unregister`, `setSubregistry`, `renew`: an ENSv2 name's registry roles; `renew` is also a wrapped child's holder extending its
 *   expiry with `canExtendExpiry`.
 * - `setManager`: an unwrapped ENSv1 name's registry owner hands it on (`setOwner`).
 * - `reclaim`: a `.eth` second-level name's registrant acts on the BaseRegistrar (`reclaim`); its `transfer` moves
 *   the registrar token, with the same authority.
 * - `approve`: the name's token approval (`approve`): a wrapped name's NameWrapper owner until `cannotApprove` is
 *   burned, or a `.eth` second-level name's registrant on the BaseRegistrar.
 * - `unwrap`, `burnFuses`: a wrapped name's NameWrapper owner unwraps it or burns its own fuses (`setFuses`), until
 *   `cannotUnwrap` or `cannotBurnFuses` is burned.
 *
 * @internal
 */
export type NameOperation =
  | "setResolver"
  | "setTtl"
  | "transfer"
  | "clearRecord"
  | "manageSubnames"
  | "unregister"
  | "renew"
  | "setManager"
  | "reclaim"
  | "setSubregistry"
  | "unwrap"
  | "burnFuses"
  | "approve"

/**
 * A change the permission engine checks: to the name, or to one of its records on its resolver.
 *
 * @internal
 */
export type Operation = NameOperation | RecordOperation

/**
 * Why the account may make a change: it owns the name, the owner approved it for all names (`operator`), for the
 * name's token (`approved`) or for this name on a resolver (`delegate`), or it holds the roles.
 *
 * @internal
 */
export type Authority = "owner" | "operator" | "approved" | "delegate" | "roles"

/**
 * The engine's answer for one operation.
 *
 * - `Denied`: the contract would revert for lack of authorization; `reason` says why.
 * - `Unsupported`: the operation cannot happen for another reason, such as the name's status or a resolver that takes
 *   no writes. Writes refuse those with their own errors, so the engine leaves them alone.
 * - `Unknown`: the resolver's permission model cannot be read.
 *
 * @internal
 */
export type Check =
  | {
    readonly _tag: "Allowed"
    readonly authority: Authority
    readonly contract: Address
    /** The resource the roles were found on, for `roles`; absent for root roles and other authorities. */
    readonly resource?: bigint | undefined
  }
  | {
    readonly _tag: "Denied"
    readonly reason:
      | AuthorizationError.NotOwner
      | AuthorizationError.MissingRoles
      | AuthorizationError.FuseBurned
      | AuthorizationError.TransferDisallowed
    readonly contract: Address
  }
  | { readonly _tag: "Unsupported"; readonly detail: string }
  | { readonly _tag: "Unknown"; readonly contract: Address }

// The owner, or an account the owner approved for all its names on `contract`.
const asOwner = (facts: Facts, owner: Address | null, contract: Address): Check => {
  if (sameAddress(owner, facts.account)) return { _tag: "Allowed", authority: "owner", contract }
  if (facts.operator) return { _tag: "Allowed", authority: "operator", contract }

  return { _tag: "Denied", contract, reason: new AuthorizationError.NotOwner(owner === null ? {} : { owner }) }
}

// ENSv2 checks `renew` at the registry's root only (contracts-v2 v2.0.2, #505), unless the registry runs an earlier
// implementation (`Facts.rootOnlyRenewal`, KL-23); the other roles on the name's token too.
const v2Roles = {
  setResolver: { role: Roles.registry.setResolver, rootOnly: false },
  unregister: { role: Roles.registry.unregister, rootOnly: false },
  setSubregistry: { role: Roles.registry.setSubregistry, rootOnly: false },
  renew: { role: Roles.registry.renew, rootOnly: true }
} as const satisfies Partial<Record<NameOperation, { readonly role: bigint; readonly rootOnly: boolean }>>

// ENSv2 transfers: the holder or its operator, and only while the holder keeps `canTransferAdmin` on the token (the
// registry ignores it at the root).
const evaluateV2Transfer = (facts: Facts, registry: Address): Check => {
  if ((facts.holderRoles & Roles.registry.canTransferAdmin) === BigInt(0)) {
    return {
      _tag: "Denied",
      contract: registry,
      reason: new AuthorizationError.TransferDisallowed({ detail: "the holder lacks canTransferAdmin on the name" })
    }
  }

  return asOwner(facts, facts.state.owner, registry)
}

// ENSv2: the role on the name's token or at its registry's root.
const evaluateV2 = (facts: Facts, operation: NameOperation, registry: Address): Check => {
  if (operation === "transfer") return evaluateV2Transfer(facts, registry)
  if (!Object.hasOwn(v2Roles, operation)) {
    return { _tag: "Unsupported", detail: `${operation} does not apply to an ENSv2 name` }
  }

  const { role, rootOnly: always } = v2Roles[operation as keyof typeof v2Roles]
  const rootOnly = operation === "renew" ? facts.rootOnlyRenewal : always
  const held = rootOnly ? facts.rootRoles : facts.roles
  if ((held & role) === role) {
    const resource = rootOnly || (facts.rootRoles & role) === role ? undefined : facts.state.resource ?? undefined

    return { _tag: "Allowed", authority: "roles", contract: registry, resource }
  }

  return {
    _tag: "Denied",
    contract: registry,
    reason: new AuthorizationError.MissingRoles({
      roles: role,
      roleNames: [operation],
      resource: rootOnly ? undefined : facts.state.resource ?? undefined,
      ...(rootOnly ? { detail: `${operation} is checked at the registry's root only` } : {})
    })
  }
}

// The NameWrapper fuses that block each change by the name's holder.
const guardingFuses = {
  setResolver: ["cannotSetResolver"],
  setTtl: ["cannotSetTtl"],
  transfer: ["cannotTransfer"],
  // `setRecord` to the zero address unwraps the name, after checking the fuses of every field it writes.
  clearRecord: ["cannotUnwrap", "cannotTransfer", "cannotSetResolver", "cannotSetTtl"],
  manageSubnames: [],
  unwrap: ["cannotUnwrap"],
  burnFuses: ["cannotBurnFuses"],
  approve: ["cannotApprove"]
} as const satisfies Partial<Record<NameOperation, ReadonlyArray<keyof typeof Fuses.nameWrapper>>>

// Wrapped ENSv1: the NameWrapper owner or an operator, until the owner burns the fuse that guards the change. An
// account approved for the token only extends the name's children.
const evaluateWrapped = (facts: Facts, operation: NameOperation, nameWrapper: Address): Check => {
  if (operation === "renew") {
    if ((facts.fuses & Fuses.nameWrapper.canExtendExpiry) !== 0) return asOwner(facts, facts.state.owner, nameWrapper)

    return {
      _tag: "Denied",
      contract: nameWrapper,
      reason: new AuthorizationError.FuseBurned({
        detail: "canExtendExpiry is not burned, so only the parent extends the name's expiry"
      })
    }
  }
  if (!Object.hasOwn(guardingFuses, operation)) {
    return { _tag: "Unsupported", detail: `${operation} does not apply to an ENSv1 name` }
  }

  const burned = guardingFuses[operation as keyof typeof guardingFuses].find((fuse) =>
    (facts.fuses & Fuses.nameWrapper[fuse]) !== 0
  )
  if (burned !== undefined) {
    return {
      _tag: "Denied",
      contract: nameWrapper,
      reason: new AuthorizationError.FuseBurned({ detail: `${burned} is burned` })
    }
  }
  // `canModifyName` refuses the owner too. `approve` checks only the owner, which `getData` clears at the expiry.
  if (facts.wrapperOutOfSync && (operation !== "approve" || facts.state.owner === null)) {
    return {
      _tag: "Denied",
      contract: nameWrapper,
      reason: new AuthorizationError.NotOwner({
        ...(facts.state.owner === null ? {} : { owner: facts.state.owner }),
        detail:
          "the name was renewed without the NameWrapper, which counts it as expired; `Wrapper.sync` gives it back to its owner"
      })
    }
  }

  return asOwner(facts, facts.state.owner, nameWrapper)
}

/**
 * Whether the account in `facts` may perform `operation`. Only registered names change: the engine answers
 * `Unsupported` for any other status, which the write reports with its own error.
 *
 * @internal
 */
export const evaluate = (facts: Facts, operation: Operation): Check => {
  const { state } = facts
  if (state.status !== "registered") return { _tag: "Unsupported", detail: `the name is ${state.status}` }
  if (typeof operation !== "string") return evaluateRecord(facts, operation)

  if (state.registry === null) return { _tag: "Unsupported", detail: "no registry holds the name" }
  if (state.protocol === "v2") return evaluateV2(facts, operation, state.registry)
  if (!state.wrapped) {
    if (operation === "renew" || operation === "unregister" || operation === "unwrap" || operation === "burnFuses") {
      return { _tag: "Unsupported", detail: `${operation} does not apply to an unwrapped ENSv1 name` }
    }
    // A `.eth` second-level name's registrar token moves, and is reclaimed, by its registrant.
    if (
      operation === "reclaim" || operation === "approve" || (operation === "transfer" && state.registrant !== null)
    ) {
      if (state.registrant === null || facts.baseRegistrar === null) {
        return { _tag: "Unsupported", detail: "only a .eth second-level name has a registrant" }
      }
      if (sameAddress(state.registrant, facts.account)) {
        return { _tag: "Allowed", authority: "owner", contract: facts.baseRegistrar }
      }
      if (facts.registrarOperator) return { _tag: "Allowed", authority: "operator", contract: facts.baseRegistrar }
      // ERC-721 lets the token's approved address move and reclaim it, but not approve another.
      if (facts.registrarApproved && operation !== "approve") {
        return { _tag: "Allowed", authority: "approved", contract: facts.baseRegistrar }
      }

      return {
        _tag: "Denied",
        contract: facts.baseRegistrar,
        reason: new AuthorizationError.NotOwner({ owner: state.registrant })
      }
    }

    return asOwner(facts, state.manager, state.registry)
  }
  if (facts.nameWrapper === null) return { _tag: "Unsupported", detail: "the deployment has no NameWrapper" }

  return evaluateWrapped(facts, operation, facts.nameWrapper)
}

/**
 * Whether the NameWrapper holds a name: the registry owner is the NameWrapper and the token has a holder
 * (`NameWrapper._isWrapped`). An expired emancipated child keeps the NameWrapper as registry owner without a holder.
 *
 * @internal
 */
export const wrapperHolds = (v1: V1Data, nameWrapper: Address): boolean =>
  nonZero(v1.wrapper.owner) !== null && sameAddress(v1.registryOwner, nameWrapper)

/**
 * Whether a wrapped parent may rewrite a child through `setSubnodeOwner` or `setSubnodeRecord`, as the NameWrapper
 * decides it (`_checkCanCallSetSubnodeOwner`) from the child's `getData`, which clears its fuses and an emancipated
 * holder once its expiry passes:
 *
 * - an expired child without a holder or a registry owner: refused only when the parent burned
 *   `cannotCreateSubdomain`;
 * - any other child: refused when the child burned `parentCannotControl`. An unwrapped child keeps the fuses it had
 *   when it was last wrapped, so a stale `parentCannotControl` protects it until its old expiry.
 *
 * None when the parent reaches the child; the parent's own authority is `manageSubnames`.
 *
 * @internal
 */
export const parentReach = (
  child: V1Data,
  parentFuses: number,
  now: bigint
): Option.Option<AuthorizationError.FuseBurned> => {
  const expired = child.wrapper.expiry < now
  if (expired && (nonZero(child.wrapper.owner) === null || nonZero(child.registryOwner) === null)) {
    return (parentFuses & Fuses.nameWrapper.cannotCreateSubdomain) === 0
      ? Option.none()
      : Option.some(new AuthorizationError.FuseBurned({ detail: "the parent burned cannotCreateSubdomain" }))
  }
  if ((child.wrapper.fuses & Fuses.nameWrapper.parentCannotControl) === 0) return Option.none()

  const until = new Date(Number(child.wrapper.expiry) * 1000).toISOString()

  return Option.some(
    new AuthorizationError.FuseBurned({
      detail: `the subname burned parentCannotControl, which protects it from its parent until ${until}`
    })
  )
}
