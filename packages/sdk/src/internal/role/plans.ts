import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, isAddressEqual, zeroAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Role from "../../Role.ts"
import type * as Write from "../../Write.ts"
import { requireAddress } from "../address.ts"
import { requireRegistered } from "../name/write.ts"
import { make as makePlan } from "../plan/plan.ts"
import { rootOnlyRenewal } from "../registry/renewal.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { make as makeWrite, type PlanContext } from "../write/write.ts"
import { fullRoles, lastAdminRoles, roleBitmapOf, ungrantable, unrevokable } from "./bitmap.ts"
import { namesOf } from "./table.ts"
import { locate, type Located } from "./target.ts"
import { isWrapperRegistry, storedRootHolder } from "./wrapperRoot.ts"

type Operation = "Role.grant" | "Role.revoke"

// What both writes check first: the account, the roles as a bitmap, and where they change. A name's registry roles
// need the name registered: an expired name's token roles are gone, and nobody may grant them.
const prepare = Effect.fnUntraced(function*(
  context: PlanContext,
  operation: Operation,
  options: Role.Scope & {
    readonly account: string
    readonly argument: string
    readonly roles: ReadonlyArray<Role.Name> | bigint
  }
): Effect.fn.Return<{
  readonly reader: Reader
  readonly account: Address
  readonly roles: bigint
  readonly located: Located
  readonly sender: Address | undefined
}, EnsforgeError.EnsforgeError> {
  const reader = { ...context.reader, context: { ...context.reader.context, operation, ensName: options.name } }
  const account = yield* Effect.fromResult(requireAddress(options.account, options.argument, reader.context))
  if (isAddressEqual(account, zeroAddress)) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidAddress({ input: account, detail: "the zero address holds no roles" }),
      ...reader.context
    })
  }
  const roles = yield* Effect.fromResult(
    roleBitmapOf(options.roles as ReadonlyArray<Role.NameOf<typeof options.target>>, options.target, reader.context)
  )
  if (roles === BigInt(0)) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidRoles({ input: options.roles, detail: "name at least one role" }),
      ...reader.context
    })
  }

  const located = yield* locate(reader, options)
  const at = { ...reader, context: { ...reader.context, contract: located.contract } }
  if (located.anyId !== null && located.loaded !== undefined) yield* requireRegistered(at, located.loaded)
  if (located.anyId !== null && located.owner === null) {
    return yield* new NameError.NameError({
      reason: new NameError.NameNotRegistered({ detail: "the registry holds no owner for the name" }),
      ...at.context
    })
  }

  return { reader: at, account, roles, located, sender: (yield* context.sender) ?? context.account }
})

// The EAC id the reads take: a registry's name id (any version of its token id), or the resource itself.
const idOf = (located: Located): bigint => located.anyId ?? located.resource

const eac = (reader: Reader, located: Located, target: Role.Target) => {
  const contract = { address: located.contract, abi: Abis.v2.permissionedRegistry, contractKind: target } as const

  return {
    roles: (id: bigint, account: Address) =>
      readContract(reader, { ...contract, functionName: "roles", args: [id, account] }),
    counts: (id: bigint, roles: bigint) =>
      Effect.map(
        readContract(reader, { ...contract, functionName: "getAssigneeCount", args: [id, roles] }),
        ([counts]) => counts
      )
  }
}

const unauthorized = (reader: Reader, account: Address, roles: bigint, target: Role.Target, detail: string) =>
  new AuthorizationError.AuthorizationError({
    reason: new AuthorizationError.CannotGrantRoles({ roles, roleNames: namesOf(roles, target), detail }),
    ...reader.context,
    account
  })

// Changing a role of the regeneration set on a name burns its token and mints it under a new id (contracts-v2).
const regenerationWarning = (located: Located, target: Role.Target, changed: bigint): Array<Plan.Warning> =>
  target === "registry" && located.anyId !== null && (changed & Roles.registryBitmaps.regeneration) !== BigInt(0)
    ? [{
      code: "TOKEN_ID_REGENERATED",
      message: "The change gives the name's token a new id; read it again with `Name.get` afterwards."
    }]
    : []

const planOf = (
  operation: Operation,
  context: PlanContext,
  reader: Reader,
  located: Located,
  call: Plan.Call["data"],
  warnings: ReadonlyArray<Plan.Warning>
): Plan.Plan =>
  makePlan({
    operation,
    chainId: reader.chainId,
    account: context.account,
    steps: [{
      id: operation === "Role.grant" ? "grant" : "revoke",
      description: operation === "Role.grant" ? "Grant roles" : "Revoke roles",
      calls: [{ to: located.contract, data: call, value: BigInt(0) }]
    }],
    warnings,
    touches: {
      names: located.loaded === undefined ? [] : [located.loaded.data.parts.name],
      addresses: [located.contract]
    }
  })

/** @internal */
export const grant = (options: Role.grant.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation: "Role.grant",
    contractKind: options.target,
    plan: Effect.fnUntraced(function*(context) {
      const { account: grantee, located, reader, roles, sender } = yield* prepare(context, "Role.grant", {
        ...options,
        account: options.grantee,
        argument: "grantee"
      })
      const { target } = options
      const onToken = target === "registry" && located.anyId !== null
      const id = idOf(located)

      // contracts-v2 #505: `renew` on a name's token renews nothing on a registry that checks it at its root (D10.3).
      const renewal = roles & (Roles.registry.renew | Roles.registry.renewAdmin)
      if (onToken && renewal !== BigInt(0) && (yield* rootOnlyRenewal(reader, located.contract))) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidRoles({
            input: namesOf(renewal, "registry"),
            detail: "this registry checks `renew` at its root only (contracts-v2 #505); grant it with `root: true`"
          }),
          ...reader.context
        })
      }

      const read = eac(reader, located, target)
      // A WrapperRegistry grants no admin role at its root, whoever holds it there (contracts-v2 `_getSettableRoles`).
      const grantsAdmins = (roles & Roles.enhancedAccessControl.adminRoles) !== BigInt(0)
      const { counts, held, senderRoles, wrapperRoot } = yield* Effect.all({
        held: read.roles(id, grantee),
        counts: read.counts(id, roles),
        senderRoles: sender === undefined
          ? Effect.succeed(undefined)
          : Effect.all([
            read.roles(id, sender),
            id === BigInt(0) ? Effect.succeed(BigInt(0)) : read.roles(BigInt(0), sender)
          ]),
        wrapperRoot: sender === undefined || target !== "registry" || located.anyId !== null || !grantsAdmins
          ? Effect.succeed(false)
          : isWrapperRegistry(reader, located.contract)
      }, { concurrency: "unbounded" })
      if (sender !== undefined && senderRoles !== undefined) {
        const missing = ungrantable(roles, senderRoles[0] | senderRoles[1], onToken || wrapperRoot)
        if (missing !== BigInt(0)) {
          const adminsRefused = (missing & Roles.enhancedAccessControl.adminRoles) !== BigInt(0)

          return yield* unauthorized(
            reader,
            sender,
            missing,
            target,
            onToken && adminsRefused
              ? "admin roles are never granted on a name's token"
              : wrapperRoot && adminsRefused
              ? "a WrapperRegistry never grants admin roles at its root"
              : "the sender lacks their admin roles"
          )
        }
      }

      // An approved operator reads with the owner's roles merged in. Which of them it also holds itself is unknown, so
      // the grant may change them.
      const operator = onToken && located.owner !== null && !isAddressEqual(located.owner, grantee)
        && (yield* readContract(reader, {
          address: located.contract,
          abi: Abis.v2.permissionedRegistry,
          functionName: "isApprovedForAll",
          args: [located.owner, grantee],
          contractKind: "registry"
        }))
      const changed = operator ? roles : roles & ~held

      // Each role counts at most 15 holders; a 16th reverts `EACMaxAssignees` (W27).
      const added = roles & ~held
      const full = fullRoles(added, counts)
      if (full !== BigInt(0)) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidRoles({
            input: namesOf(full, target),
            detail: "a role already has 15 holders, the most it can have"
          }),
          ...reader.context
        })
      }

      const abi = Abis.v2.permissionedRegistry
      const data = located.anyId === null
        ? encodeFunctionData({ abi, functionName: "grantRootRoles", args: [roles, grantee] })
        : encodeFunctionData({ abi, functionName: "grantRoles", args: [located.anyId, roles, grantee] })

      return planOf("Role.grant", context, reader, located, data, regenerationWarning(located, target, changed))
    }),
    value: () => undefined
  })

/** @internal */
export const revoke = (options: Role.revoke.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation: "Role.revoke",
    contractKind: options.target,
    plan: Effect.fnUntraced(function*(context) {
      const { account, located, reader, roles, sender } = yield* prepare(context, "Role.revoke", {
        ...options,
        account: options.holder,
        argument: "holder"
      })
      const { target } = options
      const id = idOf(located)
      const holder = target === "registry" && located.anyId === null
          && (yield* isWrapperRegistry(reader, located.contract))
        ? yield* storedRootHolder(reader, located.contract, account)
        : account

      // The registry checks `canTransferAdmin` on the holder's token before every transfer, and admin roles are never
      // granted on a token again: revoking it from the holder freezes the name until it expires (M19).
      if (
        target === "registry" && located.anyId !== null && located.owner !== null
        && isAddressEqual(located.owner, holder) && (roles & Roles.registry.canTransferAdmin) !== BigInt(0)
        && options.allowIrreversible !== true
      ) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidRoles({
            input: "canTransferAdmin",
            detail:
              "revoking it from the name's holder freezes the name until it expires; pass `allowIrreversible: true`"
          }),
          ...reader.context
        })
      }

      const read = eac(reader, located, target)
      const { held, senderRoles } = yield* Effect.all({
        held: read.roles(id, holder),
        senderRoles: sender === undefined
          ? Effect.succeed(undefined)
          : Effect.all([
            read.roles(id, sender),
            id === BigInt(0) ? Effect.succeed(BigInt(0)) : read.roles(BigInt(0), sender)
          ])
      }, { concurrency: "unbounded" })
      if (sender !== undefined && senderRoles !== undefined) {
        const missing = unrevokable(roles, senderRoles[0] | senderRoles[1])
        if (missing !== BigInt(0)) {
          return yield* unauthorized(reader, sender, missing, target, "the sender lacks their admin roles")
        }
      }

      // Admin roles whose last holder this is, with no holder at the root to manage their roles here instead.
      const admins = roles & held & Roles.enhancedAccessControl.adminRoles
      const lockout = admins === BigInt(0) ? BigInt(0) : lastAdminRoles(
        admins,
        ...(yield* Effect.all([
          read.counts(id, admins),
          id === BigInt(0) ? Effect.succeed(BigInt(0)) : read.counts(BigInt(0), admins)
        ], { concurrency: "unbounded" }))
      )

      const abi = Abis.v2.permissionedRegistry
      const data = located.anyId === null
        ? encodeFunctionData({ abi, functionName: "revokeRootRoles", args: [roles, holder] })
        : encodeFunctionData({ abi, functionName: "revokeRoles", args: [located.anyId, roles, holder] })

      return planOf("Role.revoke", context, reader, located, data, [
        ...regenerationWarning(located, target, roles & held),
        ...(lockout === BigInt(0) ? [] : [{
          code: "ROLE_ADMIN_LOCKOUT" as const,
          message: `${account} is the last holder of ${
            Arr.join(namesOf(lockout, target), ", ")
          } here, and no root holder can manage these roles in its place.`
        }])
      ])
    }),
    value: () => undefined
  })
