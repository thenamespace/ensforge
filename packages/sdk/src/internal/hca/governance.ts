import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import { type Address, encodeFunctionData, isAddressEqual, maxUint256, zeroAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as HcaGovernance from "../../HcaGovernance.ts"
import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import * as WalletError from "../../WalletError.ts"
import type * as Write from "../../Write.ts"
import { requireAddress } from "../address.ts"
import { make as makePlan } from "../plan/plan.ts"
import { ungrantable, unrevokable } from "../role/bitmap.ts"
import { readContract } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { make as makeWrite, type PlanContext } from "../write/write.ts"
import { type HcaContracts, requireHca } from "./deployment.ts"

/**
 * The names of the upgrade set roles in `bitmap`.
 *
 * @internal
 */
export const roleNamesOf = (bitmap: bigint): ReadonlyArray<Roles.AddressSetRole> =>
  Arr.filter(Record.keys(Roles.addressSet), (name) => (bitmap & Roles.addressSet[name]) !== BigInt(0))

/** @internal */
export const get = Effect.fn("HcaGovernance.get")(function*(
  ens: Ensforge.Ensforge,
  options: HcaGovernance.get.Parameters
): Effect.fn.Return<HcaGovernance.get.Value, EnsforgeError.EnsforgeError> {
  const reader = yield* Effect.fromResult(Reader.make(ens, options, { operation: "HcaGovernance.get" }))
  const contracts = yield* Effect.fromResult(requireHca(ens, reader.chainId))
  const factory = { address: contracts.factory, abi: Abis.v2.standaloneHcaFactory } as const
  if (options.implementation === undefined) {
    const owner = yield* readContract(reader, { ...factory, functionName: "owner" })

    return { owner, upgradeSet: contracts.upgradeSet }
  }

  const implementation = yield* Effect.fromResult(
    requireAddress(options.implementation, "implementation", reader.context)
  )
  const { deploymentApproved, owner, upgradeApproved } = yield* Effect.all({
    owner: readContract(reader, { ...factory, functionName: "owner" }),
    deploymentApproved: readContract(reader, {
      ...factory,
      functionName: "approvedImplementations",
      args: [implementation]
    }),
    upgradeApproved: readContract(reader, {
      address: contracts.upgradeSet,
      abi: Abis.v2.permissionedAddressSet,
      functionName: "includes",
      args: [implementation]
    })
  }, { concurrency: "unbounded" })

  return { owner, upgradeSet: contracts.upgradeSet, deploymentApproved, upgradeApproved }
})

// What every governance write starts with: the HCA contracts, and the account the calls run as (a route's, or the
// signer), which the checks are about.
const setup = Effect.fnUntraced(function*(
  context: PlanContext,
  operation: string
): Effect.fn.Return<
  { readonly reader: Reader.Reader; readonly contracts: HcaContracts; readonly sender: Address },
  EnsforgeError.EnsforgeError
> {
  const reader = { ...context.reader, context: { ...context.reader.context, operation } }
  const contracts = yield* Effect.fromResult(requireHca(reader.ens, reader.chainId))
  const sender = (yield* context.sender) ?? context.account
  if (sender === undefined) {
    return yield* new WalletError.WalletError({
      reason: new WalletError.AccountNotFound({ detail: "governance writes check the account's authority" }),
      ...reader.context
    })
  }

  return { reader: { ...reader, context: { ...reader.context, account: sender } }, contracts, sender }
})

const planOf = (operation: string, context: PlanContext, reader: Reader.Reader, step: Plan.Step): Plan.Plan =>
  makePlan({
    operation,
    chainId: reader.chainId,
    account: context.account,
    steps: [step],
    touches: { names: [], addresses: Arr.map(step.calls, (call) => call.to) }
  })

// The HCA factory is `Ownable`: only its owner approves implementations or hands the factory on.
const factoryWrite = (
  operation: string,
  description: string,
  data: (context: PlanContext, reader: Reader.Reader) => Effect.Effect<Plan.Call["data"], EnsforgeError.EnsforgeError>
): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options: undefined,
    operation,
    plan: Effect.fnUntraced(function*(context) {
      const { contracts, reader, sender } = yield* setup(context, operation)
      const at = { ...reader, context: { ...reader.context, contract: contracts.factory } }
      const owner = yield* readContract(at, {
        address: contracts.factory,
        abi: Abis.v2.standaloneHcaFactory,
        functionName: "owner"
      })
      if (!isAddressEqual(owner, sender)) {
        return yield* new AuthorizationError.AuthorizationError({
          reason: new AuthorizationError.NotOwner({ owner, detail: "the HCA factory's governance is its owner" }),
          ...at.context
        })
      }

      return planOf(operation, context, at, {
        id: "governance",
        description,
        calls: [{ to: contracts.factory, data: yield* data(context, at), value: BigInt(0) }]
      })
    }),
    value: () => undefined
  })

/** @internal */
export const setDeploymentApproval = (
  options: HcaGovernance.setDeploymentApproval.Options
): Write.Write<void, EnsforgeError.EnsforgeError> =>
  factoryWrite(
    "HcaGovernance.setDeploymentApproval",
    options.approved ? "Approve an HCA implementation for deployments" : "Withdraw an HCA implementation's approval",
    (_, reader) =>
      Effect.map(
        Effect.fromResult(requireAddress(options.implementation, "implementation", reader.context)),
        (implementation) =>
          encodeFunctionData({
            abi: Abis.v2.standaloneHcaFactory,
            functionName: "setImplementationApproval",
            args: [implementation, options.approved]
          })
      )
  )

/** @internal */
export const transfer = (options: HcaGovernance.transfer.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  factoryWrite(
    "HcaGovernance.transfer",
    "Transfer the HCA factory's governance",
    (_, reader) =>
      Effect.flatMap(
        Effect.fromResult(requireAddress(options.newOwner, "newOwner", reader.context)),
        (newOwner) =>
          isAddressEqual(newOwner, zeroAddress)
            ? Effect.fail(
              new InputError.InputError({
                reason: new InputError.InvalidAddress({
                  input: newOwner,
                  detail: "use `HcaGovernance.renounce` to leave the factory without an owner"
                }),
                ...reader.context
              })
            )
            : Effect.succeed(
              encodeFunctionData({
                abi: Abis.v2.standaloneHcaFactory,
                functionName: "transferOwnership",
                args: [newOwner]
              })
            )
      )
  )

/** @internal */
export const renounce = (): Write.Write<void, EnsforgeError.EnsforgeError> =>
  factoryWrite(
    "HcaGovernance.renounce",
    "Renounce the HCA factory's governance",
    () => Effect.succeed(encodeFunctionData({ abi: Abis.v2.standaloneHcaFactory, functionName: "renounceOwnership" }))
  )

const addressSet = Abis.v2.permissionedAddressSet

const rootRoles = (reader: Reader.Reader, contracts: HcaContracts, account: Address) =>
  readContract(reader, {
    address: contracts.upgradeSet,
    abi: addressSet,
    functionName: "roles",
    args: [BigInt(0), account]
  })

/** @internal */
export const setUpgradeApproval = (
  options: HcaGovernance.setUpgradeApproval.Options
): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation: "HcaGovernance.setUpgradeApproval",
    plan: Effect.fnUntraced(function*(context) {
      const { contracts, reader, sender } = yield* setup(context, "HcaGovernance.setUpgradeApproval")
      const at = { ...reader, context: { ...reader.context, contract: contracts.upgradeSet } }
      const implementation = yield* Effect.fromResult(
        requireAddress(options.implementation, "implementation", at.context)
      )

      const { approved, held } = yield* Effect.all({
        held: rootRoles(at, contracts, sender),
        approved: readContract(at, {
          address: contracts.upgradeSet,
          abi: addressSet,
          functionName: "includes",
          args: [implementation]
        })
      }, { concurrency: "unbounded" })
      if ((held & Roles.addressSet.approve) === BigInt(0)) {
        return yield* new AuthorizationError.AuthorizationError({
          reason: new AuthorizationError.MissingRoles({
            roles: Roles.addressSet.approve,
            roleNames: ["approve"],
            resource: BigInt(0)
          }),
          ...at.context
        })
      }
      // `approve` reverts without a reason when nothing changes.
      if (approved === options.approved) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidArgument({
            argument: "approved",
            input: options.approved,
            detail: approved ? "the upgrade set approves it already" : "the upgrade set does not approve it"
          }),
          ...at.context
        })
      }

      return planOf("HcaGovernance.setUpgradeApproval", context, at, {
        id: "governance",
        description: options.approved ? "Approve an HCA upgrade target" : "Withdraw an HCA upgrade target's approval",
        calls: [{
          to: contracts.upgradeSet,
          data: encodeFunctionData({
            abi: addressSet,
            functionName: "approve",
            args: [implementation, options.approved]
          }),
          value: BigInt(0)
        }]
      })
    }),
    value: () => undefined
  })

const rolesWrite = (
  operation: "HcaGovernance.grantRoles" | "HcaGovernance.revokeRoles",
  options: { readonly account: string; readonly argument: string; readonly roles: HcaGovernance.Roles }
): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation,
    plan: Effect.fnUntraced(function*(context) {
      const { contracts, reader, sender } = yield* setup(context, operation)
      const at = { ...reader, context: { ...reader.context, contract: contracts.upgradeSet } }
      const account = yield* Effect.fromResult(requireAddress(options.account, options.argument, at.context))
      const roles = typeof options.roles === "bigint"
        ? options.roles
        : Arr.reduce(options.roles, BigInt(0), (bitmap, name) => bitmap | (Roles.addressSet[name] ?? BigInt(0)))
      const known = Arr.reduce(Record.values(Roles.addressSet), BigInt(0), (all, role) => all | role)
      if (roles <= BigInt(0) || roles > maxUint256 || (roles & ~known) !== BigInt(0)) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidRoles({
            input: options.roles,
            detail: "name at least one of the upgrade set's roles: approve, canName and their admin roles"
          }),
          ...at.context
        })
      }

      const held = yield* rootRoles(at, contracts, sender)
      const missing = operation === "HcaGovernance.grantRoles"
        ? ungrantable(roles, held, false)
        : unrevokable(roles, held)
      if (missing !== BigInt(0)) {
        return yield* new AuthorizationError.AuthorizationError({
          reason: new AuthorizationError.CannotGrantRoles({
            roles: missing,
            roleNames: roleNamesOf(missing),
            detail: "the sender lacks their admin roles on the upgrade set"
          }),
          ...at.context
        })
      }

      const grant = operation === "HcaGovernance.grantRoles"

      return planOf(operation, context, at, {
        id: "governance",
        description: grant ? "Grant HCA upgrade set roles" : "Revoke HCA upgrade set roles",
        calls: [{
          to: contracts.upgradeSet,
          data: grant
            ? encodeFunctionData({ abi: addressSet, functionName: "grantRootRoles", args: [roles, account] })
            : encodeFunctionData({ abi: addressSet, functionName: "revokeRootRoles", args: [roles, account] }),
          value: BigInt(0)
        }]
      })
    }),
    value: () => undefined
  })

/** @internal */
export const grantRoles = (options: HcaGovernance.grantRoles.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  rolesWrite("HcaGovernance.grantRoles", { account: options.grantee, argument: "grantee", roles: options.roles })

/** @internal */
export const revokeRoles = (
  options: HcaGovernance.revokeRoles.Options
): Write.Write<void, EnsforgeError.EnsforgeError> =>
  rolesWrite("HcaGovernance.revokeRoles", { account: options.holder, argument: "holder", roles: options.roles })
