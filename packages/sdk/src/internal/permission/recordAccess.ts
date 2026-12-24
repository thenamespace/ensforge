import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { encodeFunctionData, type Hex, isAddressEqual, zeroAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Permission from "../../Permission.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import * as ResolverError from "../../ResolverError.ts"
import * as Role from "../../Role.ts"
import type * as Write from "../../Write.ts"
import { requireAddress, sameAddress } from "../address.ts"
import { load } from "../name/load.ts"
import { parts as toParts } from "../name/parts.ts"
import { requireRegistered } from "../name/write.ts"
import { make as makePlan } from "../plan/plan.ts"
import { describe } from "../resolver/describe.ts"
import { readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import { make as makeWrite } from "../write/write.ts"
import { resolverOwner } from "./facts.ts"
import { type RecordOperation, recordResource, recordRoles } from "./records.ts"
import { selectionOperations } from "./summary.ts"

const operation = "Permission.setRecordAccess"

// Every record setter's role: what access to all records grants at a PermissionedResolver's root. `link` stays out: it
// replaces a name's whole record set.
const setterRoles = Roles.resolver.setAddr | Roles.resolver.setText | Roles.resolver.setContenthash |
  Roles.resolver.setAbi | Roles.resolver.setInterface | Roles.resolver.setName | Roles.resolver.setData

// The roles below 128 bits an account holding `roles` may grant or revoke: those whose admin role it holds
// (`EACBaseRolesLib.withAdminRolesApplied`).
const grantable = (roles: bigint): bigint => {
  const admins = roles >> BigInt(128)

  return (admins << BigInt(128)) | admins
}

// One record's change on a PermissionedResolver: a role on a record's resource, or at the root for records without a
// key (content hash, name, any ABI).
interface Grant {
  readonly resource: bigint
  readonly role: bigint
  readonly setter: Hex | undefined
}

// The setter call `grantSetterRoles` decodes into a keyed record's resource and role, which also announces the key
// (`ResourceArgument`). Only the selector and the key matter.
const setterCall = (dns: Hex, record: RecordOperation): Hex | undefined => {
  const abi = Abis.v2.permissionedResolver
  switch (record.record) {
    case "text":
      return encodeFunctionData({ abi, functionName: "setText", args: [dns, record.key, ""] })
    case "data":
      return encodeFunctionData({ abi, functionName: "setData", args: [dns, record.key, "0x"] })
    case "address":
      return encodeFunctionData({ abi, functionName: "setAddress", args: [dns, record.coinType, "0x"] })
    case "abi":
      return encodeFunctionData({ abi, functionName: "setABI", args: [dns, record.contentType, "0x"] })
    case "interface":
      return encodeFunctionData({ abi, functionName: "setInterface", args: [dns, record.interfaceId, zeroAddress] })
    default:
      return undefined
  }
}

const widening = (context: EnsforgeError.Context, detail: string) =>
  new InputError.InputError({
    reason: new InputError.InvalidArgument({ argument: "allowScopeWidening", input: false, detail }),
    ...context
  })

/** @internal */
export const setRecordAccess = (
  options: Permission.setRecordAccess.Options
): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation,
    contractKind: "resolver",
    plan: Effect.fnUntraced(function*(context) {
      const parts = yield* Effect.fromResult(toParts(options.name, { ...context.reader.context, operation }))
      const reader = { ...context.reader, context: { ...context.reader.context, operation, ensName: parts.name } }
      const sender = (yield* context.sender) ?? context.account
      const grantee = yield* Effect.fromResult(requireAddress(options.grantee, "grantee", reader.context))
      const revoke = options.revoke === true

      const loaded = yield* load(reader, parts)
      yield* requireRegistered(reader, loaded)
      const resolver = loaded.state.resolver
      if (resolver === null) {
        return yield* new ResolverError.ResolverError({
          reason: new ResolverError.ResolverNotFound({ ensName: parts.name }),
          ...reader.context
        })
      }
      const description = yield* describe(reader, resolver, parts.node)
      const unsupported = (detail: string) =>
        new ResolverError.ResolverError({
          reason: new ResolverError.ResolverProfileUnsupported({ detail }),
          ...reader.context,
          contract: resolver
        })
      const call = (data: Hex): Plan.Call => ({ to: resolver, data, value: BigInt(0) })

      const calls: Array<Plan.Call> = []
      if (description.authorization === "roles") {
        const abi = Abis.v2.permissionedResolver
        const all = options.records === undefined || options.records === "all"
        if (all && !revoke && options.allowScopeWidening !== true) {
          return yield* widening(
            reader.context,
            "access to all records covers every record of every name on the resolver; pass `allowScopeWidening: true`"
          )
        }

        const selection: Records.Selection = typeof options.records === "object" ? options.records : {}
        const records = all ? [] : yield* selectionOperations(selection, reader.context)
        const grants: ReadonlyArray<Grant> = all
          ? [{ resource: BigInt(0), role: setterRoles, setter: undefined }]
          : yield* Effect.forEach(records, ([, , record]) => {
            if (record.record === "pubkey") {
              return Effect.fail(unsupported("PermissionedResolvers store no public keys"))
            }
            // Content hash and name records, and any ABI content type (`abi: true`), exist only at the root.
            const setter = record.record === "abi" && selection.abi === true ? undefined : setterCall(parts.dns, record)

            return Effect.succeed({
              resource: setter === undefined ? BigInt(0) : recordResource(record),
              role: Roles.resolver[recordRoles[record.record]],
              setter
            })
          })
        if (grants.length === 0) {
          return yield* new InputError.InputError({
            reason: new InputError.InvalidArgument({ argument: "records", detail: "name at least one record" }),
            ...reader.context
          })
        }

        if (sender !== undefined) {
          const resolverRoles = { address: resolver, abi, functionName: "roles", contractKind: "resolver" } as const
          const resources = Arr.dedupe([BigInt(0), ...Arr.map(grants, (grant) => grant.resource)])
          const held = new Map(
            yield* Effect.forEach(resources, (resource) =>
              Effect.map(
                readContract(reader, { ...resolverRoles, args: [resource, sender] }),
                (roles) => [resource, roles] as const
              ), { concurrency: "unbounded" })
          )
          const root = held.get(BigInt(0)) ?? BigInt(0)
          const refused = Arr.findFirst(grants, (grant) => {
            const roles = grant.resource === BigInt(0) ? root : root | (held.get(grant.resource) ?? BigInt(0))

            return (grantable(roles) & grant.role) !== grant.role
          })
          if (Option.isSome(refused)) {
            return yield* new AuthorizationError.AuthorizationError({
              reason: new AuthorizationError.CannotGrantRoles({
                roles: refused.value.role,
                roleNames: Role.toNames(refused.value.role, "resolver"),
                detail: `granting or revoking ${
                  Role.toNames(refused.value.role, "resolver").join(", ")
                } needs its admin role on the resolver`
              }),
              ...reader.context,
              account: sender,
              contract: resolver
            })
          }
        }

        for (const grant of grants) {
          calls.push(call(
            grant.resource === BigInt(0)
              ? encodeFunctionData({
                abi,
                functionName: revoke ? "revokeRootRoles" : "grantRootRoles",
                args: [grant.role, grantee]
              })
              : revoke || grant.setter === undefined
              ? encodeFunctionData({ abi, functionName: "revokeRoles", args: [grant.resource, grant.role, grantee] })
              : encodeFunctionData({ abi, functionName: "grantSetterRoles", args: [grant.setter, grantee] })
          ))
        }
      } else if (description.authorization === "owner") {
        // A delegate writes every record of the name: there is no narrower grant on a node-authorized resolver.
        if (!revoke && options.allowScopeWidening !== true) {
          return yield* widening(
            reader.context,
            "a resolver delegate may write every record of the name; pass `allowScopeWidening: true`"
          )
        }

        const owner = resolverOwner(reader, loaded, description)
        const publicResolver = { address: resolver, abi: Abis.v1.publicResolver, contractKind: "resolver" } as const
        const delegated = yield* readContractOrUndefined(reader, {
          ...publicResolver,
          functionName: "isApprovedFor",
          args: [owner ?? zeroAddress, parts.node, grantee]
        })
        if (delegated === undefined) return yield* unsupported("the resolver takes no per-name delegates")
        // `approve` records the delegate for its caller: from anyone but the owner it grants nothing.
        if (sender !== undefined && !sameAddress(owner, sender)) {
          return yield* new AuthorizationError.AuthorizationError({
            reason: new AuthorizationError.NotOwner({
              ...(owner === null ? {} : { owner }),
              detail: "a delegate is approved by the owner the resolver checks"
            }),
            ...reader.context,
            account: sender,
            contract: resolver
          })
        }
        if (sender !== undefined && isAddressEqual(grantee, sender)) {
          return yield* new InputError.InputError({
            reason: new InputError.InvalidArgument({
              argument: "grantee",
              input: grantee,
              detail: "the owner cannot delegate to itself"
            }),
            ...reader.context
          })
        }

        calls.push(call(encodeFunctionData({
          ...publicResolver,
          functionName: "approve",
          args: [parts.node, grantee, !revoke]
        })))
      } else {
        return yield* unsupported("the resolver has no record access to grant")
      }

      return makePlan({
        operation,
        chainId: reader.chainId,
        account: context.account,
        steps: [{ id: "access", description: revoke ? "Revoke record access" : "Grant record access", calls }],
        touches: { names: [parts.name], addresses: [resolver] }
      })
    }),
    value: () => undefined
  })
