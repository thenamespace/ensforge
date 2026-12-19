/**
 * Addresses of the proxies ENSv2's VerifiableFactory deploys, before they are deployed: PermissionedResolvers, user
 * registries and HCAs. The address depends on the factory, its proxy logic, the deployer and a salt, so the salts the
 * ENS app derives are here too.
 *
 * **Example** (Predicting an account's shared resolver)
 *
 * ```ts import.meta.vitest
 * import { Deployments, VerifiableProxy } from "@ensforge/contracts"
 *
 * const owner = "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8"
 *
 * VerifiableProxy.predictAddress({
 *   factory: Deployments.mainnet.v2.verifiableFactories.resolvers,
 *   deployer: owner,
 *   salt: VerifiableProxy.ownedResolverSalt(owner)
 * }) // => "0x04B48A429040bD220157E7A4b1CB46579A1F4750"
 * ```
 *
 * @stability stable
 * @since 1.3.0
 */
import { type Address, concat, encodeAbiParameters, getContractAddress, type Hex, keccak256, stringToHex } from "viem"

import type { VerifiableFactory } from "./deployments/types.ts"

/**
 * The address of the proxy `VerifiableFactory.deployProxy(implementation, salt, data)` deploys when `deployer` calls
 * it.
 *
 * **Details**
 *
 * The factory salts CREATE2 with `keccak256(abi.encode(deployer, salt))` and appends that salt to a minimal proxy of
 * its `proxyLogic()`, so the implementation and the initialization data do not change the address. Use the factory
 * the proxy is deployed through: `Deployments.V2.verifiableFactories` lists them.
 *
 * @see https://github.com/ensdomains/contracts-v2/blob/567be9ef11cb2820364ef9e07b11487d709e5962/contracts/src/hca/libraries/HCAResolverPolicyLib.sol
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const predictAddress = (options: {
  readonly factory: VerifiableFactory
  /** `msg.sender` of `deployProxy`. */
  readonly deployer: Address
  readonly salt: bigint
}): Address => {
  const outerSalt = keccak256(
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [options.deployer, options.salt])
  )
  const bytecode = concat([
    "0x3d604d80600a3d3981f3363d3d373d3d3d363d73",
    options.factory.proxyLogic,
    "0x5af43d82803e903d91602b57fd5bf3",
    outerSalt
  ])

  return getContractAddress({ bytecode, from: options.factory.address, opcode: "CREATE2", salt: outerSalt })
}

/**
 * The salt of an account's shared PermissionedResolver, as the ENS app derives it:
 * `keccak256(abi.encode(keccak256("OwnedResolver"), owner, 0))`. Deployed by `owner` through
 * `verifiableFactories.resolvers`, it gives the same resolver in the app and in ensforge.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const ownedResolverSalt = (owner: Address): bigint =>
  BigInt(
    keccak256(
      encodeAbiParameters(
        [{ type: "bytes32" }, { type: "address" }, { type: "uint256" }],
        [keccak256(stringToHex("OwnedResolver")), owner, BigInt(0)]
      )
    )
  )

/**
 * The salt of the UserRegistry that holds a migrated name's subnames, as the ENS app derives it:
 * `keccak256(abi.encode(keccak256("ENSManagerMigrationUserRegistry:v1"), parentNode))`. The app deploys it through
 * `verifiableFactories.userRegistries`.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const migrationUserRegistrySalt = (parentNode: Hex): bigint =>
  BigInt(
    keccak256(
      encodeAbiParameters(
        [{ type: "bytes32" }, { type: "bytes32" }],
        [keccak256(stringToHex("ENSManagerMigrationUserRegistry:v1")), parentNode]
      )
    )
  )

/**
 * The salt `StandaloneHCAFactory` deploys an HCA with: `keccak256(abi.encode(userSalt, owner, implementation))`. The
 * HCA's address is the proxy the factory itself deploys, so pass the factory contract as `deployer`.
 *
 * **Example** (Predicting an HCA)
 *
 * ```ts import.meta.vitest
 * import { Deployments, VerifiableProxy } from "@ensforge/contracts"
 *
 * const { hca, verifiableFactories } = Deployments.mainnet.v2
 *
 * VerifiableProxy.predictAddress({
 *   factory: verifiableFactories.hcas,
 *   deployer: hca.standaloneFactory,
 *   salt: VerifiableProxy.hcaDeploymentSalt({
 *     owner: "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539",
 *     implementation: hca.standaloneImplementation
 *   })
 * }) // => "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8"
 * ```
 *
 * @see https://github.com/ensdomains/contracts-v2/blob/567be9ef11cb2820364ef9e07b11487d709e5962/contracts/src/hca/StandaloneHCAFactory.sol
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const hcaDeploymentSalt = (options: {
  readonly owner: Address
  readonly implementation: Address
  /** The factory's `userSalt`. The ENS app always passes 0, the default. */
  readonly userSalt?: bigint | undefined
}): bigint =>
  BigInt(
    keccak256(
      encodeAbiParameters(
        [{ type: "uint256" }, { type: "address" }, { type: "address" }],
        [options.userSalt ?? BigInt(0), options.owner, options.implementation]
      )
    )
  )
