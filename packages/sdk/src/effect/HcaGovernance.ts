/**
 * Governance of the HCA contracts: which implementations the HCA factory deploys, which the upgrade set lets HCAs
 * upgrade to, who holds the upgrade set's roles, and who owns the factory. Reads are Effects that read the
 * `Ensforge` service.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as Root from "../HcaGovernance.ts"
import * as reads from "../internal/hca/governance.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * A role of the HCA upgrade set; see `HcaGovernance.Role` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Role = Root.Role

/**
 * Upgrade set roles: names, or a bitmap; see `HcaGovernance.Roles` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Roles = Root.Roles

/**
 * What planning a governance write fails with; see `HcaGovernance.ErrorType` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ErrorType = Root.ErrorType

/**
 * Reads who governs the HCA contracts, and an implementation's approvals.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = (
  options: Root.get.Parameters = {}
): Effect.Effect<Root.get.Value, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.get(ens, options))

/**
 * Approves an implementation for new HCAs, or withdraws the approval; see `HcaGovernance.setDeploymentApproval`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setDeploymentApproval: typeof Root.setDeploymentApproval = Root.setDeploymentApproval

/**
 * Adds an implementation to the upgrade set, or removes it; see `HcaGovernance.setUpgradeApproval`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setUpgradeApproval: typeof Root.setUpgradeApproval = Root.setUpgradeApproval

/**
 * Grants upgrade set roles; see `HcaGovernance.grantRoles` in the Promise API.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const grantRoles: typeof Root.grantRoles = Root.grantRoles

/**
 * Revokes upgrade set roles; see `HcaGovernance.revokeRoles` in the Promise API.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const revokeRoles: typeof Root.revokeRoles = Root.revokeRoles

/**
 * Transfers the HCA factory to a new owner; see `HcaGovernance.transfer` in the Promise API.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const transfer: typeof Root.transfer = Root.transfer

/**
 * Leaves the HCA factory without an owner; see `HcaGovernance.renounce` in the Promise API.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const renounce: typeof Root.renounce = Root.renounce
