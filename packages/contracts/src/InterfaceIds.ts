/**
 * ERC-165 interface IDs of the ENSv2 registries and resolvers and of the ENS resolver profiles, for
 * `supportsInterface` checks.
 *
 * **Example** (Detecting a PermissionedResolver)
 *
 * ```ts import.meta.vitest
 * import { Abis, InterfaceIds } from "@ensforge/contracts"
 * import { encodeFunctionData } from "viem"
 *
 * const data = encodeFunctionData({
 *   abi: Abis.shared.erc165,
 *   functionName: "supportsInterface",
 *   args: [InterfaceIds.resolver.permissionedResolver]
 * })
 *
 * data.slice(10, 18) // => "8c2427cc"
 * ```
 *
 * @stability stable
 * @since 1.3.0
 */

/**
 * The ERC-165 interface ID of `supportsInterface(bytes4)` itself.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const erc165 = "0x01ffc9a7" as const

/**
 * Interface IDs of the ENSv2 registry interfaces in contracts-v2 v2.0.2.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const registry = {
  registry: "0x51f67f40",
  ownedRegistry: "0x63560a8e",
  permissionedRegistry: "0xc18bd555",
  standardRegistry: "0xb844ab6c",
  temporalRegistry: "0x6f537c72",
  tokenizedRegistry: "0x91b3c037",
  wrapperRegistry: "0xf5586a0b"
} as const

/**
 * One value of {@link registry}.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RegistryInterfaceId = (typeof registry)[keyof typeof registry]

/**
 * Interface IDs of the ENSv2 resolver interfaces in contracts-v2 v2.0.2.
 *
 * **Details**
 *
 * `addressSetter` is `IAddressSetter` (`setAddress(bytes,uint256,bytes)`): setters that take the DNS-encoded name,
 * declared by every resolver built on contracts-v2's `AbstractRecordResolver`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const resolver = {
  permissionedResolver: "0x8c2427cc",
  permissionedResolverInitializable: "0x33cc44a0",
  addressSetter: "0xb4436dde"
} as const

/**
 * One value of {@link resolver}.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ResolverInterfaceId = (typeof resolver)[keyof typeof resolver]

/**
 * Interface IDs of `IWrapperRegistryInitializable`, one per initializer.
 *
 * **Details**
 *
 * `fuseDerived` is `initialize(bytes32,address)`, which derives roles from the wrapped name's fuses: the build on
 * mainnet and Sepolia. `explicit` is `initialize(bytes32,address,string,uint256)`, the build Sepolia ran before its
 * 2026-12-07 redeploy. The `wrapperRegistryInitializer` capability of a deployment profile says which one a chain
 * has.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const wrapperRegistryInitializable = {
  explicit: "0x1542c01a",
  fuseDerived: "0x6910e334"
} as const

/**
 * Interface IDs of the ENS resolver profiles (ENSIP-1 and its successors), keyed by profile.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const resolverProfiles = {
  abi: "0x2203ab56",
  addr: "0x3b3b57de",
  address: "0xf1cb7e06",
  contenthash: "0xbc1c58d1",
  data: "0xecbfada3",
  dnsRecord: "0xa8fa5682",
  dnsZone: "0x5c98042b",
  extended: "0x9061b923",
  extendedDns: "0x8ef98a7e",
  hasAddress: "0x32f111d7",
  interface: "0x124a319c",
  name: "0x691f3431",
  pubkey: "0xc8690233",
  text: "0x59d1d43c",
  versionable: "0xd700ff33"
} as const
