import * as Abis from "@ensforge/contracts/Abis"
import { type Address, encodeFunctionData, type Hex, hexToBigInt, zeroAddress } from "viem"

import type * as Plan from "../../Plan.ts"

// The ENSv1 registry and NameWrapper calls the subname routes and the ownership writes share. `setResolver`, `setTTL`
// and `setRecord` have one signature on both contracts, so `to` picks the registry or the NameWrapper.

const call = (to: Address, data: Hex): Plan.Call => ({ to, data, value: BigInt(0) })

/**
 * A child of `parentNode`, keyed by label for the NameWrapper and by labelhash for the registry.
 *
 * @internal
 */
export interface Child {
  readonly parentNode: Hex
  /** The child's label in text: the NameWrapper hashes it. Never an encoded `[hash]` label. */
  readonly label: string
  readonly labelhash: Hex
}

/**
 * Points `node` at `resolver`, on the registry or the NameWrapper.
 *
 * @internal
 */
export const setResolver = (to: Address, node: Hex, resolver: Address): Plan.Call =>
  call(to, encodeFunctionData({ abi: Abis.v1.ensRegistry, functionName: "setResolver", args: [node, resolver] }))

/**
 * Sets the TTL of `node`, on the registry or the NameWrapper.
 *
 * @internal
 */
export const setTtl = (to: Address, node: Hex, ttl: bigint): Plan.Call =>
  call(to, encodeFunctionData({ abi: Abis.v1.ensRegistry, functionName: "setTTL", args: [node, ttl] }))

/**
 * Clears `node`'s owner, resolver and TTL as its own holder, on the registry or the NameWrapper.
 *
 * @internal
 */
export const clearRecord = (to: Address, node: Hex): Plan.Call =>
  call(
    to,
    encodeFunctionData({
      abi: Abis.v1.ensRegistry,
      functionName: "setRecord",
      args: [node, zeroAddress, zeroAddress, BigInt(0)]
    })
  )

/**
 * Sets the registry owner of `node`, as its owner or operator.
 *
 * @internal
 */
export const setOwner = (registry: Address, node: Hex, owner: Address): Plan.Call =>
  call(registry, encodeFunctionData({ abi: Abis.v1.ensRegistry, functionName: "setOwner", args: [node, owner] }))

/**
 * Writes a child's owner, resolver and TTL from its parent in the registry.
 *
 * @internal
 */
export const registrySetSubnodeRecord = (
  registry: Address,
  child: Child,
  record: { readonly owner: Address; readonly resolver: Address; readonly ttl: bigint }
): Plan.Call =>
  call(
    registry,
    encodeFunctionData({
      abi: Abis.v1.ensRegistry,
      functionName: "setSubnodeRecord",
      args: [child.parentNode, child.labelhash, record.owner, record.resolver, record.ttl]
    })
  )

/**
 * Sets a child's owner from its parent in the registry.
 *
 * @internal
 */
export const registrySetSubnodeOwner = (registry: Address, child: Child, owner: Address): Plan.Call =>
  call(
    registry,
    encodeFunctionData({
      abi: Abis.v1.ensRegistry,
      functionName: "setSubnodeOwner",
      args: [child.parentNode, child.labelhash, owner]
    })
  )

/**
 * Writes a child's owner, resolver, TTL, fuses and expiry from its wrapped parent. It wraps a child the NameWrapper
 * does not hold, and unwraps one it gives to the zero address.
 *
 * @internal
 */
export const wrapperSetSubnodeRecord = (
  nameWrapper: Address,
  child: Child,
  record: {
    readonly owner: Address
    readonly resolver: Address
    readonly ttl: bigint
    readonly fuses: number
    readonly expiry: bigint
  }
): Plan.Call =>
  call(
    nameWrapper,
    encodeFunctionData({
      abi: Abis.v1.nameWrapper,
      functionName: "setSubnodeRecord",
      args: [child.parentNode, child.label, record.owner, record.resolver, record.ttl, record.fuses, record.expiry]
    })
  )

/**
 * Sets a child's owner, fuses and expiry from its wrapped parent, wrapping the child when needed.
 *
 * @internal
 */
export const wrapperSetSubnodeOwner = (
  nameWrapper: Address,
  child: Child,
  record: { readonly owner: Address; readonly fuses: number; readonly expiry: bigint }
): Plan.Call =>
  call(
    nameWrapper,
    encodeFunctionData({
      abi: Abis.v1.nameWrapper,
      functionName: "setSubnodeOwner",
      args: [child.parentNode, child.label, record.owner, record.fuses, record.expiry]
    })
  )

/**
 * Burns a wrapped child's fuses from its parent and sets its expiry.
 *
 * @internal
 */
export const setChildFuses = (nameWrapper: Address, child: Child, fuses: number, expiry: bigint): Plan.Call =>
  call(
    nameWrapper,
    encodeFunctionData({
      abi: Abis.v1.nameWrapper,
      functionName: "setChildFuses",
      args: [child.parentNode, child.labelhash, fuses, expiry]
    })
  )

/**
 * Extends a wrapped child's expiry, as its parent, or as its holder when it has `canExtendExpiry`.
 *
 * @internal
 */
export const extendExpiry = (nameWrapper: Address, child: Child, expiry: bigint): Plan.Call =>
  call(
    nameWrapper,
    encodeFunctionData({
      abi: Abis.v1.nameWrapper,
      functionName: "extendExpiry",
      args: [child.parentNode, child.labelhash, expiry]
    })
  )

/**
 * Moves a wrapped name's token from `from` to `to`.
 *
 * @internal
 */
export const safeTransferFrom = (nameWrapper: Address, from: Address, to: Address, node: Hex): Plan.Call =>
  call(
    nameWrapper,
    encodeFunctionData({
      abi: Abis.v1.nameWrapper,
      functionName: "safeTransferFrom",
      args: [from, to, hexToBigInt(node), BigInt(1), "0x"]
    })
  )

/**
 * Points the registry owner (manager) of a `.eth` second-level name at `owner`, as its registrant.
 *
 * @internal
 */
export const registrarReclaim = (baseRegistrar: Address, labelhash: Hex, owner: Address): Plan.Call =>
  call(
    baseRegistrar,
    encodeFunctionData({ abi: Abis.v1.baseRegistrar, functionName: "reclaim", args: [hexToBigInt(labelhash), owner] })
  )

/**
 * Moves a `.eth` second-level name's registrar token from `from` to `to`; the registry owner stays.
 *
 * @internal
 */
export const registrarTransfer = (baseRegistrar: Address, from: Address, to: Address, labelhash: Hex): Plan.Call =>
  call(
    baseRegistrar,
    encodeFunctionData({
      abi: Abis.v1.baseRegistrar,
      functionName: "safeTransferFrom",
      args: [from, to, hexToBigInt(labelhash)]
    })
  )
