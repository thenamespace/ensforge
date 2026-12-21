import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import { type Address, encodeFunctionData, isAddressEqual } from "viem"

import type * as Plan from "../../Plan.ts"
import * as V2Calls from "../subname/v2Calls.ts"
import type { Subname } from "./replaceSource.ts"
import type { Held } from "./replaceTarget.ts"

/**
 * The calls that copy `subnames` into `registry`: `setParent` when `parent` is given, then each subname the registry
 * lacks registered with its owner's roles and the other holders' roles granted. A subname an earlier run copied gets
 * only what it misses: the resolver, subregistry and expiry the old registry has now, and the roles not yet granted.
 *
 * @internal
 */
export const copyCalls = (options: {
  readonly registry: Address
  readonly parent: { readonly registry: Address; readonly label: string } | undefined
  readonly subnames: ReadonlyArray<Subname>
  readonly held: ReadonlyArray<Held | undefined>
}): ReadonlyArray<Plan.Call> => {
  const { registry } = options
  const call = (data: Plan.Call["data"]): Plan.Call => ({ to: registry, data, value: BigInt(0) })
  const abi = Abis.v2.permissionedRegistry

  const calls: Array<Plan.Call> = []
  if (options.parent !== undefined) {
    calls.push(call(encodeFunctionData({
      abi: Abis.v2.userRegistry,
      functionName: "setParent",
      args: [options.parent.registry, options.parent.label]
    })))
  }
  for (const [index, subname] of options.subnames.entries()) {
    const held = options.held[index]
    if (held === undefined) {
      calls.push(V2Calls.register(registry, {
        label: subname.label,
        owner: subname.owner,
        subregistry: subname.subregistry,
        resolver: subname.resolver,
        roleBitmap: Arr.reduce(
          Arr.filter(subname.grants, (grant) => isAddressEqual(grant.account, subname.owner)),
          BigInt(0),
          (roles, grant) => roles | grant.roleBitmap
        ),
        expiry: subname.expiry
      }))
    } else {
      if (!isAddressEqual(held.resolver, subname.resolver)) {
        calls.push(
          call(encodeFunctionData({ abi, functionName: "setResolver", args: [subname.labelId, subname.resolver] }))
        )
      }
      if (!isAddressEqual(held.subregistry, subname.subregistry)) {
        calls.push(
          call(
            encodeFunctionData({ abi, functionName: "setSubregistry", args: [subname.labelId, subname.subregistry] })
          )
        )
      }
      if (held.expiry < subname.expiry) calls.push(V2Calls.renew(registry, subname.labelId, subname.expiry))
    }

    for (const [grantIndex, grant] of subname.grants.entries()) {
      // `register` gave the owner its roles; a resumed copy grants what a holder still misses.
      const missing = held === undefined
        ? (isAddressEqual(grant.account, subname.owner) ? BigInt(0) : grant.roleBitmap)
        : grant.roleBitmap & ~(held.roles[grantIndex] ?? BigInt(0))
      if (missing === BigInt(0)) continue

      calls.push(
        call(encodeFunctionData({ abi, functionName: "grantRoles", args: [subname.labelId, missing, grant.account] }))
      )
    }
  }

  return calls
}
