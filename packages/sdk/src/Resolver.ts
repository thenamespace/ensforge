/**
 * Resolvers: what kind a resolver is, who may write to it, and the record profiles it supports.
 *
 * @stability stable
 * @since 1.3.0
 */
import type { Address } from "viem"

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
 * `roles`, nobody (`none`), or `unknown`.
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
