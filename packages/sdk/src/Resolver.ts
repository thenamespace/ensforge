/**
 * Resolvers: what kind a resolver is, who may write to it, and the record profiles it supports.
 *
 * @stability stable
 * @since 1.3.0
 */
import type { Address, Hex } from "viem"

import type * as Ensforge from "./Ensforge.ts"
import * as reads from "./internal/resolver/get.ts"
import { run } from "./internal/run.ts"

/**
 * What a resolver contract is.
 *
 * **Details**
 *
 * - `public-resolver`: an ENSv1 PublicResolver, the current one or an older one.
 * - `public-resolver-v2`: ENSv2's PublicResolverV2, for names the NameWrapper knows.
 * - `permissioned-resolver`: an ENSv2 PermissionedResolver, with role-based permissions.
 * - `ens-v1-resolver`: ENSv2's bridge that reads names still on ENSv1. It is read-only.
 * - `ens-v2-resolver`: ENSv1's bridge that reads migrated names from ENSv2. It is read-only.
 * - `dns`: a DNS resolver: the off-chain DNS, TLD, alias or TXT resolver.
 * - `extended`: another ENSIP-10 resolver, usually a wildcard or CCIP-Read one.
 * - `custom`: any other resolver.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Kind =
  | "public-resolver"
  | "public-resolver-v2"
  | "permissioned-resolver"
  | "ens-v1-resolver"
  | "ens-v2-resolver"
  | "dns"
  | "extended"
  | "custom"

/**
 * Who may change records on a resolver: the name's `owner` with its operators and delegates, accounts holding
 * `roles`, nobody (`none`), or `unknown`. ENSv2's PublicResolver authorizes through the NameWrapper, so for a name
 * the NameWrapper does not know it is `none`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Authorization = "owner" | "roles" | "none" | "unknown"

/**
 * The record profiles a resolver supports, as it declares them through ERC-165.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Profiles {
  /** The ETH address, `addr(bytes32)`. */
  readonly addr: boolean
  /** Multi-coin addresses (ENSIP-9). */
  readonly addresses: boolean
  readonly text: boolean
  readonly contentHash: boolean
  readonly abi: boolean
  readonly pubkey: boolean
  /** The `name` record. */
  readonly name: boolean
  readonly interfaces: boolean
  /** Data records (ENSIP-24). */
  readonly data: boolean
  /** ENSIP-10 `resolve(bytes,bytes)`, for wildcard and off-chain resolution. */
  readonly extended: boolean
}

/**
 * The resolver of a name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Info {
  readonly address: Address
  /** The chain the resolver is on: an L2's for a name in an L2 namespace, the ENS chain's otherwise. */
  readonly chainId: number
  /**
   * Whether the name has no resolver of its own and another one serves it: a parent's wildcard resolver, or the
   * ENSv1 resolver behind the ENSv1 bridge. Records cannot be written for the name there.
   */
  readonly inherited: boolean
  /**
   * Whether resolving the name reaches this resolver. It is `false` for a name's own resolver that resolution no
   * longer uses, such as an ENSv1 name ENSv2 holds no reservation for after the launch.
   */
  readonly serving: boolean
  readonly kind: Kind
  readonly authorization: Authorization
  readonly profiles: Profiles
  /** The name's ENSv1 record version, which `clear` bumps; `null` when the resolver does not version records. */
  readonly version: bigint | null
}

/**
 * A name's record set on a PermissionedResolver.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Link {
  readonly resolver: Address
  /** The record set's ID. Names linked to one record set share its records. */
  readonly recordId: bigint
}

/**
 * Aborts a Promise read: it rejects with `signal.reason` and stops its requests.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface SignalOption {
  readonly signal?: AbortSignal | undefined
}

/**
 * Types of `Resolver.get`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace get {
  /**
   * What `Resolver.get` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & {
    readonly name: string
    /** Fail with `ResolverError` (`ResolverNotFound`) instead of answering `null` when nothing serves the name. */
    readonly strict?: boolean | undefined
  }
}

/**
 * Describes the resolver of a name: its own, or the one that serves it from an ancestor or its L2.
 *
 * **Details**
 *
 * - It reads the kind, who may write records, the profiles the resolver declares (ERC-165) and the record version.
 * - For an ENSv1 name ENSv2 serves through the ENSv1 bridge, it describes the ENSv1 resolver behind the bridge.
 * - For a name in an L2 namespace, it describes the name's resolver on its L2 when the client reaches that chain.
 * - It returns `null` when nothing serves the name, and fails with `ResolverError` (`ResolverNotFound`) instead with
 *   `strict`.
 *
 * **Example** (Describing a resolver)
 *
 * ```ts
 * import { Ensforge, Resolver } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const resolver = await Resolver.get(ens, { name: "nick.eth" })
 * console.log(resolver?.kind, resolver?.profiles.text)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function get(
  ens: Ensforge.Ensforge,
  options: get.Parameters & SignalOption & { readonly strict: true }
): Promise<Info>
export function get(ens: Ensforge.Ensforge, options: get.Parameters & SignalOption): Promise<Info | null>
export function get(ens: Ensforge.Ensforge, options: get.Parameters & SignalOption): Promise<Info | null> {
  return run(reads.get(ens, options), options)
}

/**
 * Types of `Resolver.getLink`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getLink {
  /**
   * What `Resolver.getLink` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & {
    readonly name: string
    /**
     * Fail with `ResolverError` instead of answering `null`: `ResolverNotFound` without a resolver,
     * `ResolverProfileUnsupported` when it is not a PermissionedResolver, `RecordNotFound` before the name's first
     * record.
     */
    readonly strict?: boolean | undefined
  }
}

/**
 * Reads the record set a name uses on its PermissionedResolver.
 *
 * **Details**
 *
 * It returns `null` when the name has no PermissionedResolver or no records on it yet.
 *
 * **Example** (Reading a link)
 *
 * ```ts
 * import { Ensforge, Resolver } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const link = await Resolver.getLink(ens, { name: "nick.eth" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function getLink(
  ens: Ensforge.Ensforge,
  options: getLink.Parameters & SignalOption & { readonly strict: true }
): Promise<Link>
export function getLink(ens: Ensforge.Ensforge, options: getLink.Parameters & SignalOption): Promise<Link | null>
export function getLink(ens: Ensforge.Ensforge, options: getLink.Parameters & SignalOption): Promise<Link | null> {
  return run(reads.getLink(ens, options), options)
}

/**
 * Types of `Resolver.resolve`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace resolve {
  /**
   * What `Resolver.resolve` sends: the name, and the resolver call to answer.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.ReadOptions & { readonly name: string; readonly data: Hex }

  /**
   * What the resolver answered, as it encoded it.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Result {
    /** The ABI-encoded answer of the call. */
    readonly data: Hex
    /** The resolver that answered. */
    readonly resolver: Address
  }
}

/**
 * Sends any resolver call for a name through the Universal Resolver (ENSIP-10), wildcards and CCIP-Read included.
 *
 * **Details**
 *
 * Use it for records ensforge has no reader for. Decode the answer with the resolver's ABI. Fails with `InputError`
 * (`InvalidArgument`) for calldata shorter than a selector.
 *
 * **Example** (Reading a text record by hand)
 *
 * ```ts
 * import { Abis } from "@ensforge/contracts"
 * import { Ensforge, Resolver } from "@ensforge/sdk"
 * import { encodeFunctionData, namehash } from "viem"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const data = encodeFunctionData({
 *   abi: Abis.shared.textResolver,
 *   functionName: "text",
 *   args: [namehash("nick.eth"), "url"]
 * })
 * const answer = await Resolver.resolve(ens, { name: "nick.eth", data })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const resolve = (
  ens: Ensforge.Ensforge,
  options: resolve.Parameters & SignalOption
): Promise<resolve.Result> => run(reads.resolve(ens, options), options)
