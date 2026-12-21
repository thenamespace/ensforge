/**
 * The ABIs of the ENS contracts, the L2 name systems and the Safe accounts ensforge reads, as viem-ready `as const`
 * arrays. Each group holds full contract ABIs and, under `interfaces`, the trimmed ABIs of the interfaces callers code
 * against.
 *
 * **Example** (Reading the owner of a name)
 *
 * ```ts import.meta.vitest
 * import { Abis } from "@ensforge/contracts"
 * import { encodeFunctionData, namehash } from "viem"
 *
 * const data = encodeFunctionData({ abi: Abis.v1.ensRegistry, functionName: "owner", args: [namehash("ens.eth")] })
 *
 * data.slice(0, 10) // => "0x02571be3"
 * ```
 *
 * @stability stable
 * @since 1.3.0
 */

/**
 * ENSv1 contract ABIs from ens-contracts: the registry, registrars, NameWrapper, resolvers and reverse registrars.
 *
 * @stability stable
 * @since 1.3.0
 */
export * as v1 from "./abis/v1.ts"

/**
 * ENSv2 contract ABIs from contracts-v2: registries, the ETH registrar, resolvers, migration and HCA contracts.
 *
 * @stability stable
 * @since 1.3.0
 */
export * as v2 from "./abis/v2.ts"

/**
 * ABIs shared by ENSv1 and ENSv2: token standards, ERC-165, resolver profiles, and every error and event.
 *
 * @stability stable
 * @since 1.3.0
 */
export * as shared from "./abis/shared.ts"

/**
 * Basenames contract ABIs: `base.eth` names on Base.
 *
 * @stability stable
 * @since 1.3.0
 */
export * as basenames from "./abis/basenames.ts"

/**
 * Celonames contract ABIs: `celo.eth` names on Celo.
 *
 * @stability stable
 * @since 1.3.0
 */
export * as celonames from "./abis/celonames.ts"

/**
 * Durin contract ABIs: L2 subname registries behind an L1 resolver. Durin is experimental upstream.
 *
 * @stability stable
 * @since 1.3.0
 */
export * as durin from "./abis/durin.ts"

/**
 * Namespace contract ABIs: L2 subnames of Namespace parent names.
 *
 * @stability stable
 * @since 1.3.0
 */
export * as namespace from "./abis/namespace.ts"

/**
 * Safe smart account ABIs: the Safe v1.4.1 singleton, its proxy factory and `MultiSendCallOnly`.
 *
 * @stability stable
 * @since 1.3.0
 */
export * as safe from "./abis/safe.ts"
