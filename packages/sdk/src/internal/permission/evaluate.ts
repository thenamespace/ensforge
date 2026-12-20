import * as Fuses from "@ensforge/contracts/Fuses"
import * as Roles from "@ensforge/contracts/Roles"
import type { Address } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import { sameAddress } from "../address.ts"
import type { Facts } from "./facts.ts"
import { evaluateRecord, type RecordOperation } from "./records.ts"

/**
 * A change to the name itself, checked against the registry or NameWrapper that holds it.
 *
 * @internal
 */
export type NameOperation = "setResolver"

/**
 * A change the permission engine checks: to the name, or to one of its records on its resolver.
 *
 * @internal
 */
export type Operation = NameOperation | RecordOperation

/**
 * Why the account may make a change: it owns the name, the owner approved it for all names (`operator`) or for this
 * name on a resolver (`delegate`), or it holds the roles.
 *
 * @internal
 */
export type Authority = "owner" | "operator" | "delegate" | "roles"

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
  | { readonly _tag: "Allowed"; readonly authority: Authority; readonly contract: Address }
  | {
    readonly _tag: "Denied"
    readonly reason: AuthorizationError.NotOwner | AuthorizationError.MissingRoles | AuthorizationError.FuseBurned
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

// ENSv2: the role on the name's token or at its registry's root.
const evaluateV2 = (facts: Facts, operation: NameOperation, registry: Address): Check => {
  const role = Roles.registry[operation]
  if ((facts.roles & role) === role) return { _tag: "Allowed", authority: "roles", contract: registry }

  return {
    _tag: "Denied",
    contract: registry,
    reason: new AuthorizationError.MissingRoles({
      roles: role,
      roleNames: [operation],
      resource: facts.state.resource ?? undefined
    })
  }
}

const guardingFuses = { setResolver: "cannotSetResolver" } as const satisfies Record<
  NameOperation,
  keyof typeof Fuses.nameWrapper
>

// Wrapped ENSv1: the NameWrapper owner or an operator, until the owner burns the fuse that guards the change. An
// account approved for the token only extends the name's children.
const evaluateWrapped = (facts: Facts, operation: NameOperation, nameWrapper: Address): Check => {
  const fuse = guardingFuses[operation]
  if ((facts.fuses & Fuses.nameWrapper[fuse]) !== 0) {
    return {
      _tag: "Denied",
      contract: nameWrapper,
      reason: new AuthorizationError.FuseBurned({ detail: `${fuse} is burned` })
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
  if (!state.wrapped) return asOwner(facts, state.manager, state.registry)
  if (facts.nameWrapper === null) return { _tag: "Unsupported", detail: "the deployment has no NameWrapper" }

  return evaluateWrapped(facts, operation, facts.nameWrapper)
}
