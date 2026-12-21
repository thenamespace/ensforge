/**
 * Governance of the HCA contracts: which implementations the HCA factory deploys, which the upgrade set lets HCAs
 * upgrade to, who holds the upgrade set's roles, and who owns the factory.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as ContractRoles from "@ensforge/contracts/Roles"
import type { Address } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as ChainError from "./ChainError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as HcaError from "./HcaError.ts"
import type * as InputError from "./InputError.ts"
import * as reads from "./internal/hca/governance.ts"
import { run } from "./internal/run.ts"
import * as writes from "./internal/write/write.ts"
import type * as WalletError from "./WalletError.ts"
import type * as Write from "./Write.ts"

/**
 * Aborts a Promise call: it rejects with `signal.reason` and stops its requests.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface SignalOption {
  readonly signal?: AbortSignal | undefined
}

/**
 * A role of the HCA upgrade set: `approve` adds and removes upgrade targets, `canName` names contracts, and each
 * `…Admin` role grants and revokes its role.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Role = ContractRoles.AddressSetRole

/**
 * Upgrade set roles: names, or a bitmap of `Roles.addressSet` from `@ensforge/contracts`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Roles = ReadonlyArray<Role> | bigint

/**
 * Types of `HcaGovernance.get`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace get {
  /**
   * An implementation to read the approvals of, besides the factory's owner.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & { readonly implementation?: Address | undefined }

  /**
   * The factory's owner and the upgrade set, and with `implementation`, whether the factory deploys it and the
   * upgrade set lets HCAs upgrade to it.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Value {
    readonly owner: Address
    readonly upgradeSet: Address
    readonly deploymentApproved?: boolean | undefined
    readonly upgradeApproved?: boolean | undefined
  }

  /**
   * What `HcaGovernance.get` fails with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType = HcaError.HcaError | InputError.InputError | ConfigError.ConfigError | ChainError.ChainError
}

/**
 * Reads who governs the HCA contracts, and an implementation's approvals.
 *
 * **Example** (Reading an implementation's approvals)
 *
 * ```ts
 * import { Ensforge, HcaGovernance } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const { owner, deploymentApproved, upgradeApproved } = await HcaGovernance.get(ens, {
 *   implementation: "0x116F462FA078ec0009e9b25DCd60309E70aaC4F4"
 * })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = (ens: Ensforge.Ensforge, options: get.Parameters & SignalOption = {}): Promise<get.Value> =>
  run(reads.get(ens, options), options)

/**
 * What planning a governance write fails with.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ErrorType =
  | HcaError.HcaError
  | AuthorizationError.AuthorizationError
  | InputError.InputError
  | WalletError.WalletError

/**
 * Types of `HcaGovernance.setDeploymentApproval`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace setDeploymentApproval {
  /**
   * The implementation, and whether the factory may deploy new HCAs with it.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly implementation: Address
    readonly approved: boolean
  }
}

/**
 * Approves an implementation for new HCAs, or withdraws the approval. Only the factory's owner can.
 *
 * **Details**
 *
 * Withdrawing it stops new deployments only: deployed HCAs keep running it. Fails with `AuthorizationError`
 * (`NotOwner`) before anything is sent when the signer does not own the factory.
 *
 * **Example** (Approving an implementation)
 *
 * ```ts import.meta.vitest
 * import { HcaGovernance } from "@ensforge/sdk"
 *
 * const write = HcaGovernance.setDeploymentApproval({
 *   implementation: "0x116F462FA078ec0009e9b25DCd60309E70aaC4F4",
 *   approved: true
 * })
 *
 * write.operation // => "HcaGovernance.setDeploymentApproval"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setDeploymentApproval = (options: setDeploymentApproval.Options): Write.Write<void, ErrorType> =>
  writes.lazy(
    "HcaGovernance.setDeploymentApproval",
    options,
    () => import("./internal/hca/governance.ts").then((planner) => planner.setDeploymentApproval(options))
  ) as Write.Write<void, ErrorType>

/**
 * Types of `HcaGovernance.setUpgradeApproval`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace setUpgradeApproval {
  /**
   * The implementation, and whether HCAs may upgrade to it.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly implementation: Address
    readonly approved: boolean
  }
}

/**
 * Adds an implementation to the upgrade set, or removes it. Needs the upgrade set's `approve` role.
 *
 * **Details**
 *
 * Fails with `AuthorizationError` (`MissingRoles`) without the role, and with `InputError` (`InvalidArgument`) when
 * the set holds the implementation as asked already.
 *
 * **Example** (Approving an upgrade target)
 *
 * ```ts import.meta.vitest
 * import { HcaGovernance } from "@ensforge/sdk"
 *
 * const write = HcaGovernance.setUpgradeApproval({
 *   implementation: "0x116F462FA078ec0009e9b25DCd60309E70aaC4F4",
 *   approved: true
 * })
 *
 * write.operation // => "HcaGovernance.setUpgradeApproval"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setUpgradeApproval = (options: setUpgradeApproval.Options): Write.Write<void, ErrorType> =>
  writes.lazy(
    "HcaGovernance.setUpgradeApproval",
    options,
    () => import("./internal/hca/governance.ts").then((planner) => planner.setUpgradeApproval(options))
  ) as Write.Write<void, ErrorType>

/**
 * Types of `HcaGovernance.grantRoles`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace grantRoles {
  /**
   * The account that gets the roles, and the roles.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly grantee: Address
    readonly roles: Roles
  }
}

/**
 * Grants upgrade set roles. Granting a role needs its admin role.
 *
 * **Details**
 *
 * Fails with `AuthorizationError` (`CannotGrantRoles`) when the signer lacks an admin role, and with `InputError`
 * (`InvalidRoles`) for roles the upgrade set does not have.
 *
 * **Example** (Letting an account approve upgrade targets)
 *
 * ```ts import.meta.vitest
 * import { HcaGovernance } from "@ensforge/sdk"
 *
 * const write = HcaGovernance.grantRoles({
 *   grantee: "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539",
 *   roles: ["approve"]
 * })
 *
 * write.operation // => "HcaGovernance.grantRoles"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const grantRoles = (options: grantRoles.Options): Write.Write<void, ErrorType> =>
  writes.lazy(
    "HcaGovernance.grantRoles",
    options,
    () => import("./internal/hca/governance.ts").then((planner) => planner.grantRoles(options))
  ) as Write.Write<void, ErrorType>

/**
 * Types of `HcaGovernance.revokeRoles`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace revokeRoles {
  /**
   * The account that loses the roles, and the roles.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly holder: Address
    readonly roles: Roles
  }
}

/**
 * Revokes upgrade set roles. Revoking a role needs its admin role.
 *
 * **Details**
 *
 * Fails with `AuthorizationError` (`CannotGrantRoles`) when the signer lacks an admin role.
 *
 * **Example** (Taking the approve role back)
 *
 * ```ts import.meta.vitest
 * import { HcaGovernance } from "@ensforge/sdk"
 *
 * const write = HcaGovernance.revokeRoles({
 *   holder: "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539",
 *   roles: ["approve"]
 * })
 *
 * write.operation // => "HcaGovernance.revokeRoles"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const revokeRoles = (options: revokeRoles.Options): Write.Write<void, ErrorType> =>
  writes.lazy(
    "HcaGovernance.revokeRoles",
    options,
    () => import("./internal/hca/governance.ts").then((planner) => planner.revokeRoles(options))
  ) as Write.Write<void, ErrorType>

/**
 * Types of `HcaGovernance.transfer`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace transfer {
  /**
   * The factory's new owner.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly newOwner: Address
  }
}

/**
 * Transfers the HCA factory to a new owner, who then governs deployments. Only the factory's owner can.
 *
 * **Example** (Handing the factory on)
 *
 * ```ts import.meta.vitest
 * import { HcaGovernance } from "@ensforge/sdk"
 *
 * const write = HcaGovernance.transfer({ newOwner: "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539" })
 *
 * write.operation // => "HcaGovernance.transfer"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const transfer = (options: transfer.Options): Write.Write<void, ErrorType> =>
  writes.lazy(
    "HcaGovernance.transfer",
    options,
    () => import("./internal/hca/governance.ts").then((planner) => planner.transfer(options))
  ) as Write.Write<void, ErrorType>

/**
 * Leaves the HCA factory without an owner: nobody can approve or withdraw implementations again. Only the factory's
 * owner can.
 *
 * **Example** (Renouncing the factory)
 *
 * ```ts import.meta.vitest
 * import { HcaGovernance } from "@ensforge/sdk"
 *
 * HcaGovernance.renounce().operation // => "HcaGovernance.renounce"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const renounce = (): Write.Write<void, ErrorType> =>
  writes.lazy(
    "HcaGovernance.renounce",
    undefined,
    () => import("./internal/hca/governance.ts").then((planner) => planner.renounce())
  ) as Write.Write<void, ErrorType>
