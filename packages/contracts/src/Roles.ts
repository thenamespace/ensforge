/**
 * The EnhancedAccessControl roles of ENSv2 registries and PermissionedResolvers, as bitmaps. Each role is one nybble
 * of the low 128 bits; its admin role is the same nybble 128 bits higher.
 *
 * **Example** (Checking a registry role)
 *
 * ```ts import.meta.vitest
 * import { Roles } from "@ensforge/contracts"
 *
 * const bitmap = Roles.registry.setResolver | Roles.registry.setResolverAdmin
 * const canRenew = (bitmap & Roles.registry.renew) !== BigInt(0)
 *
 * canRenew // => false
 * ```
 *
 * @stability stable
 * @since 1.3.0
 */
import { encodePacked, type Hex, keccak256, stringToHex } from "viem"

const role = (nybble: number): bigint => BigInt(1) << BigInt(nybble * 4)
const admin = (nybble: number): bigint => role(nybble) << BigInt(128)

/**
 * The masks of every role and of every admin role.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const enhancedAccessControl: {
  readonly allRoles: bigint
  readonly adminRoles: bigint
} = {
  allRoles: BigInt("0x1111111111111111111111111111111111111111111111111111111111111111"),
  adminRoles: BigInt("0x1111111111111111111111111111111100000000000000000000000000000000")
}

/**
 * The registry roles of contracts-v2 v2.0.2 `RegistryRolesLib`.
 *
 * **Details**
 *
 * `registrar`, `registerReserved`, `setParent`, `renew`, `setUri`, `canName` and `upgrade` are checked on the
 * registry root only. `unregister`, `setSubregistry` and `setResolver` are checked on the root or the name's token.
 * `canTransfer` is checked on the child registry, `canTransferAdmin` on the token holder. `wasReserved` tags a name
 * registered through `registerReserved` and cannot be revoked.
 *
 * @see https://github.com/ensdomains/contracts-v2/blob/567be9ef11cb2820364ef9e07b11487d709e5962/contracts/src/registry/libraries/RegistryRolesLib.sol
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const registry = {
  registrar: role(0),
  registrarAdmin: admin(0),
  registerReserved: role(1),
  registerReservedAdmin: admin(1),
  setParent: role(2),
  setParentAdmin: admin(2),
  unregister: role(3),
  unregisterAdmin: admin(3),
  renew: role(4),
  renewAdmin: admin(4),
  setSubregistry: role(5),
  setSubregistryAdmin: admin(5),
  setResolver: role(6),
  setResolverAdmin: admin(6),
  canTransfer: role(7),
  canTransferAdmin: admin(7),
  wasReserved: role(8),
  setUri: role(9),
  setUriAdmin: admin(9),
  canName: role(30),
  canNameAdmin: admin(30),
  upgrade: role(31),
  upgradeAdmin: admin(31)
} as const

/**
 * The name of a registry role: a key of {@link registry}.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RegistryRole = keyof typeof registry

const unemancipated = registry.canTransferAdmin | registry.setSubregistry | registry.setSubregistryAdmin
  | registry.setResolver | registry.setResolverAdmin | registry.unregister | registry.unregisterAdmin

/**
 * The registry role sets of contracts-v2 v2.0.2.
 *
 * **Details**
 *
 * - `unemancipated`: anyone but the sole owner holding one of these on a name means the name is not emancipated.
 *   The renew and upgrade roles are not in it.
 * - `regeneration`: changing one of these regenerates the name's token ID.
 * - `registration`: the roles `ETHRegistrar` grants a new `.eth` owner, a sensible default for any name its owner
 *   should control.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const registryBitmaps: {
  readonly unemancipated: bigint
  readonly regeneration: bigint
  readonly registration: bigint
} = {
  unemancipated,
  regeneration: unemancipated | registry.canTransfer,
  registration: registry.setSubregistry | registry.setSubregistryAdmin | registry.setResolver
    | registry.setResolverAdmin | registry.canTransferAdmin
}

/**
 * The PermissionedResolver roles of contracts-v2 v2.0.2 `PermissionedResolverLib`.
 *
 * @see https://github.com/ensdomains/contracts-v2/blob/567be9ef11cb2820364ef9e07b11487d709e5962/contracts/src/resolver/libraries/PermissionedResolverLib.sol
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const resolver = {
  setAddr: role(0),
  setAddrAdmin: admin(0),
  setText: role(1),
  setTextAdmin: admin(1),
  setContenthash: role(2),
  setContenthashAdmin: admin(2),
  setAbi: role(3),
  setAbiAdmin: admin(3),
  setInterface: role(4),
  setInterfaceAdmin: admin(4),
  setName: role(5),
  setNameAdmin: admin(5),
  setData: role(6),
  setDataAdmin: admin(6),
  link: role(7),
  linkAdmin: admin(7),
  canName: role(30),
  canNameAdmin: admin(30),
  upgrade: role(31),
  upgradeAdmin: admin(31)
} as const

/**
 * The name of a PermissionedResolver role: a key of {@link resolver}.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ResolverRole = keyof typeof resolver

/**
 * The roles of contracts-v2 v2.0.2 `PermissionedAddressSet`, such as the HCA upgrade set: `approve` adds and removes
 * addresses, `canName` names contracts through the ContractNamer. Both are checked on the root resource.
 *
 * @see https://github.com/ensdomains/contracts-v2/blob/567be9ef11cb2820364ef9e07b11487d709e5962/contracts/src/utils/interfaces/IPermissionedAddressSet.sol
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const addressSet = {
  approve: role(0),
  approveAdmin: admin(0),
  canName: role(1),
  canNameAdmin: admin(1)
} as const

/**
 * The name of a PermissionedAddressSet role: a key of {@link addressSet}.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type AddressSetRole = keyof typeof addressSet

/**
 * The PermissionedResolver resource a record argument maps to. A setter checks its role on this resource or on the
 * root resource.
 *
 * **Details**
 *
 * Matches `PermissionedResolver.decodeSetter` in contracts-v2 v2.0.2: the `keccak256` of the text or data key, or of
 * the packed coin type, content type or interface ID. Content hash and name records take no argument and exist only
 * on the root resource.
 *
 * **Example** (The resource behind `setText(name, "url", …)`)
 *
 * ```ts import.meta.vitest
 * import { Roles } from "@ensforge/contracts"
 * import { keccak256, stringToHex } from "viem"
 *
 * Roles.resolverResource({ text: "url" }) === BigInt(keccak256(stringToHex("url"))) // => true
 * ```
 *
 * @see https://github.com/ensdomains/contracts-v2/blob/567be9ef11cb2820364ef9e07b11487d709e5962/contracts/src/resolver/PermissionedResolver.sol
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const resolverResource = (
  record:
    | { readonly text: string }
    | { readonly data: string }
    | { readonly address: bigint }
    | { readonly abi: bigint }
    | { readonly interface: Hex }
): bigint => {
  if ("text" in record) return BigInt(keccak256(stringToHex(record.text)))
  if ("data" in record) return BigInt(keccak256(stringToHex(record.data)))
  if ("address" in record) return BigInt(keccak256(encodePacked(["uint256"], [record.address])))
  if ("abi" in record) return BigInt(keccak256(encodePacked(["uint256"], [record.abi])))
  return BigInt(keccak256(encodePacked(["bytes4"], [record.interface])))
}
