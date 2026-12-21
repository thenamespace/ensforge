import * as Roles from "@ensforge/contracts/Roles"
import type { Hex } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import type * as Role from "../../Role.ts"
import { sameAddress } from "../address.ts"
import type { Check } from "./evaluate.ts"
import type { Facts } from "./facts.ts"

/**
 * One record a write changes on a name's resolver. Keys are already parsed: coin types and ABI content types are
 * numbers.
 *
 * `link` covers `clear` too: a PermissionedResolver clears a name by linking it to a fresh record set.
 *
 * @internal
 */
export type RecordOperation =
  | { readonly record: "text"; readonly key: string }
  | { readonly record: "data"; readonly key: string }
  | { readonly record: "address"; readonly coinType: bigint }
  | { readonly record: "abi"; readonly contentType: bigint }
  | { readonly record: "interface"; readonly interfaceId: Hex }
  | { readonly record: "contentHash" | "name" | "pubkey" | "link" }

/**
 * The PermissionedResolver role each record needs. PermissionedResolvers store no public keys.
 *
 * @internal
 */
export const recordRoles: { readonly [K in Exclude<RecordOperation["record"], "pubkey">]: Role.ResolverName } = {
  text: "setText",
  data: "setData",
  address: "setAddr",
  abi: "setAbi",
  interface: "setInterface",
  contentHash: "setContenthash",
  name: "setName",
  link: "link"
}

/**
 * The PermissionedResolver resource a record operation checks besides the root; `0` for records without a key.
 *
 * @internal
 */
export const recordResource = (operation: RecordOperation): bigint => {
  switch (operation.record) {
    case "text":
      return Roles.resolverResource({ text: operation.key })
    case "data":
      return Roles.resolverResource({ data: operation.key })
    case "address":
      return Roles.resolverResource({ address: operation.coinType })
    case "abi":
      return Roles.resolverResource({ abi: operation.contentType })
    case "interface":
      return Roles.resolverResource({ interface: operation.interfaceId })
    default:
      return BigInt(0)
  }
}

/**
 * Whether the account may write a record: PermissionedResolver roles at the root or on the record's resource, or the
 * owner, an operator or a delegate on a resolver that authorizes by node.
 *
 * @internal
 */
export const evaluateRecord = (facts: Facts, operation: RecordOperation): Check => {
  const resolver = facts.resolver
  if (resolver === null) return { _tag: "Unsupported", detail: "the name has no resolver" }

  switch (resolver._tag) {
    case "Closed":
      return { _tag: "Unsupported", detail: "the resolver takes no record writes" }
    case "Roles": {
      if (operation.record === "pubkey") {
        return { _tag: "Unsupported", detail: "PermissionedResolvers do not store public keys" }
      }

      const name = recordRoles[operation.record]
      const role = Roles.resolver[name]
      const resource = recordResource(operation)
      const held = resolver.rootRoles | (resolver.resourceRoles.get(resource) ?? BigInt(0))
      if ((held & role) === role) {
        return {
          _tag: "Allowed",
          authority: "roles",
          contract: resolver.address,
          resource: (resolver.rootRoles & role) === role ? undefined : resource
        }
      }

      return {
        _tag: "Denied",
        contract: resolver.address,
        reason: new AuthorizationError.MissingRoles({ roles: role, roleNames: [name], resource })
      }
    }
    case "Owner": {
      // A resolver without the PublicResolver approval functions has a permission model ensforge cannot read, unless
      // it is an early PublicResolver: those let the owner write, and other accounts only through an `authorisations`
      // table (February 2020) ensforge does not read.
      if (resolver.operator === undefined && resolver.delegate === undefined && !resolver.publicResolver) {
        return { _tag: "Unknown", contract: resolver.address }
      }

      const authority = sameAddress(resolver.owner, facts.account)
        ? "owner"
        : resolver.operator === true
        ? "operator"
        : resolver.delegate === true
        ? "delegate"
        : null
      if (authority !== null) return { _tag: "Allowed", authority, contract: resolver.address }

      return {
        _tag: "Denied",
        contract: resolver.address,
        reason: new AuthorizationError.NotOwner(resolver.owner === null ? {} : { owner: resolver.owner })
      }
    }
  }
}
