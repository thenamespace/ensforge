import type { Address } from "viem"

import type * as Resolver from "../../Resolver.ts"
import { sameAddress } from "../address.ts"
import type { RegistryState } from "../name/state.ts"
import type { Check, NameOperation, Operation } from "./evaluate.ts"
import { recordRoles } from "./records.ts"

/**
 * An ENSv2 change the explainer reads beyond the engine's operations: creating subnames in, and upgrading, the name's
 * subregistry, and granting or revoking the name's registry roles.
 *
 * @internal
 */
export type RegistryAction = "createSubnames" | "upgradeRegistry" | "grantRoles"

/**
 * A change the explainer explains: one of the engine's operations, or a registry action.
 *
 * @internal
 */
export type Action = Operation | RegistryAction

/**
 * Where a name's permissions live, as the explainer's sentences name them.
 *
 * @internal
 */
export interface Place {
  readonly state: RegistryState
  readonly nameWrapper: Address | null
  readonly baseRegistrar: Address | null
  /** How the name's resolver authorizes record writes; `null` without a resolver. */
  readonly authorization: Resolver.Authorization | null
}

// The ENSv2 registry role each name action needs.
const v2Roles: { readonly [K in "setResolver" | "setSubregistry" | "unregister" | "renew"]: string } = {
  setResolver: "setResolver",
  setSubregistry: "setSubregistry",
  unregister: "unregister",
  renew: "renew"
}

// The NameWrapper fuses that close each change to a wrapped name's holder.
const wrapperFuses: { readonly [K in NameOperation]?: string } = {
  setResolver: "cannotSetResolver",
  setTtl: "cannotSetTtl",
  transfer: "cannotTransfer",
  approve: "cannotApprove",
  unwrap: "cannotUnwrap",
  burnFuses: "cannotBurnFuses",
  clearRecord: "cannotUnwrap, cannotTransfer, cannotSetResolver and cannotSetTtl"
}

const registrarRule = (operation: NameOperation): string =>
  operation === "approve"
    ? "The registrant, who holds the name's .eth registrar token, or an operator it approved for all its names."
    : "The registrant, who holds the name's .eth registrar token, an operator it approved for all its names, or the " +
      "token's approved address."

const recordRule = (place: Place, operation: Exclude<Operation, string>): string => {
  switch (place.authorization) {
    case null:
      return "No one until the name has a resolver."
    case "none":
      return "No one: the resolver takes no record writes."
    case "unknown":
      return "Unknown: ensforge cannot read the resolver's permission model."
    case "roles": {
      if (operation.record === "pubkey") return "No one: PermissionedResolvers store no public keys."

      const role = recordRoles[operation.record]
      const keyed = operation.record !== "contentHash" && operation.record !== "name" && operation.record !== "link"

      return keyed
        ? `An account holding ${role} at the PermissionedResolver's root or on this record's key. Roles there cover ` +
          "every name on the resolver."
        : `An account holding ${role} at the PermissionedResolver's root, which covers every name on the resolver.`
    }
    case "owner":
      return "The name's owner as the resolver reads it, an operator the owner approved for all its names on the " +
        "resolver, or a delegate the owner approved for this name."
  }
}

/**
 * Who the contract lets perform `action` on the name, in one sentence.
 *
 * @internal
 */
export const ruleOf = (place: Place, action: Action): string => {
  const { state } = place
  if (typeof action !== "string") return recordRule(place, action)

  if (state.protocol === "v2") {
    switch (action) {
      case "transfer":
        return "The token holder, or an operator it approved for all its names, while the holder keeps " +
          "canTransferAdmin on the name."
      case "renew":
        return "An account holding renew at the root of the name's registry."
      case "createSubnames":
        return "An account holding registrar at the root of the name's subregistry."
      case "upgradeRegistry":
        return "An account holding upgrade at the root of the name's subregistry."
      case "grantRoles":
        return "An account holding a role's admin role on the name's token or at its registry's root grants and " +
          "revokes that role on the name."
      default:
        return Object.hasOwn(v2Roles, action)
          ? `An account holding ${
            v2Roles[action as keyof typeof v2Roles]
          } on the name's token or at the root of its registry.`
          : `No one: ${action} does not apply to an ENSv2 name.`
    }
  }
  if (action === "createSubnames" || action === "upgradeRegistry" || action === "grantRoles") {
    return `No one: ${action} applies to ENSv2 names only.`
  }

  if (state.wrapped) {
    if (action === "renew") {
      return "The NameWrapper token's owner, or an operator it approved, once the parent burned canExtendExpiry. " +
        "Otherwise only the parent extends it."
    }
    if (action === "manageSubnames") {
      return "The NameWrapper token's owner, or an operator it approved. A subname that burned parentCannotControl " +
        "is out of its reach."
    }
    const fuse = wrapperFuses[action]

    return fuse === undefined
      ? `No one: ${action} does not apply to a wrapped name.`
      : `The NameWrapper token's owner, or an operator it approved, until ${fuse} is burned.`
  }

  if (action === "reclaim" || action === "approve" || (action === "transfer" && state.registrant !== null)) {
    return registrarRule(action)
  }
  if (action === "setManager" && state.registrant !== null) {
    return "The registrant, by reclaiming the name, or the manager in the ENS registry and its operators."
  }

  return "The name's manager in the ENS registry, or an operator the manager approved for all its names."
}

const operatorOf = (place: Place, contract: Address): string => {
  if (sameAddress(place.baseRegistrar, contract)) return "the registrant approved on the BaseRegistrar"
  if (sameAddress(place.nameWrapper, contract)) return "the NameWrapper token's owner approved"
  if (place.state.protocol === "v2" && sameAddress(place.state.registry, contract)) {
    return "the token holder approved on the registry"
  }
  if (sameAddress(place.state.registry, contract)) return "the manager approved in the ENS registry"

  return "the owner approved on the resolver"
}

const ownerOf = (place: Place, action: Action, contract: Address): string => {
  if (typeof action !== "string") return "owns the name, as the resolver reads it"
  if (sameAddress(place.baseRegistrar, contract)) return "is the registrant: it holds the name's .eth registrar token"
  if (sameAddress(place.nameWrapper, contract)) return "holds the name's NameWrapper token"
  if (place.state.protocol === "v2") return "holds the name's token in its registry"

  return "manages the name in the ENS registry"
}

const rolesOf = (action: Action, check: Check & { _tag: "Allowed" }, administered: string): string => {
  const root = check.resource === undefined
  if (typeof action !== "string") {
    const role = action.record === "pubkey" ? "" : recordRoles[action.record]

    return root
      ? `holds ${role} at the resolver's root, which covers every name on the resolver`
      : `holds ${role} for this record's key on the resolver, which covers it on every name the resolver serves`
  }

  switch (action) {
    case "createSubnames":
      return "holds registrar at the root of the name's subregistry"
    case "upgradeRegistry":
      return "holds upgrade at the root of the name's subregistry"
    case "grantRoles":
      return root
        ? `holds admin roles at the root of the name's registry: ${administered}`
        : `holds admin roles on the name's token: ${administered}`
    default:
      return root
        ? `holds ${action} at the root of the name's registry, which covers every name in it`
        : `holds ${action} on the name's token`
  }
}

/**
 * Why an account the engine allows may perform `action`, as a phrase that follows the account. `administered` lists
 * the admin roles a `grantRoles` holder holds.
 *
 * @internal
 */
export const reasonOf = (
  place: Place,
  action: Action,
  check: Check & { _tag: "Allowed" },
  administered: string
): string => {
  switch (check.authority) {
    case "owner":
      return ownerOf(place, action, check.contract)
    case "operator":
      return `is an operator ${operatorOf(place, check.contract)} for all its names`
    case "approved":
      return "is the approved address of the name's .eth registrar token"
    case "delegate":
      return "is a delegate the owner approved for this name on the resolver"
    case "roles":
      return rolesOf(action, check, administered)
  }
}
