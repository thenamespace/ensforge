import * as Abis from "@ensforge/contracts/Abis"
import { type Address, encodeFunctionData } from "viem"

import type * as Plan from "../../Plan.ts"

// The ENSv2 calls of subname writes, on the registry that holds the child: its parent's subregistry.

/**
 * Registers `label` in a PermissionedRegistry, with its own subregistry, resolver, roles and expiry.
 *
 * @internal
 */
export const register = (registry: Address, child: {
  readonly label: string
  readonly owner: Address
  readonly subregistry: Address
  readonly resolver: Address
  readonly roleBitmap: bigint
  readonly expiry: bigint
}): Plan.Call => ({
  to: registry,
  data: encodeFunctionData({
    abi: Abis.v2.permissionedRegistry,
    functionName: "register",
    args: [child.label, child.owner, child.subregistry, child.resolver, child.roleBitmap, child.expiry]
  }),
  value: BigInt(0)
})

/**
 * Moves a child's expiry; v2.0.2 registries check `renew` at their root only (#505).
 *
 * @internal
 */
export const renew = (registry: Address, tokenId: bigint, expiry: bigint): Plan.Call => ({
  to: registry,
  data: encodeFunctionData({ abi: Abis.v2.permissionedRegistry, functionName: "renew", args: [tokenId, expiry] }),
  value: BigInt(0)
})

/**
 * Unregisters a child, which also drops its subregistry: its own children become unreachable.
 *
 * @internal
 */
export const unregister = (registry: Address, tokenId: bigint): Plan.Call => ({
  to: registry,
  data: encodeFunctionData({ abi: Abis.v2.permissionedRegistry, functionName: "unregister", args: [tokenId] }),
  value: BigInt(0)
})
