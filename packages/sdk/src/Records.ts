/**
 * ENS records: addresses, texts, content hashes, ABIs and the other resolver profiles, read wherever a name lives.
 *
 * @stability stable
 * @since 1.3.0
 */
import type { Abi, Address, Hex } from "viem"

import type * as CoinType from "./CoinType.ts"
import type * as ContentHash from "./ContentHash.ts"
import type * as Ensforge from "./Ensforge.ts"
import * as reads from "./internal/records/get.ts"
import { run } from "./internal/run.ts"

/**
 * Which records `Records.get` reads. Each key adds the matching field to the result.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Selection {
  /** Text record keys, such as `["url", "avatar", "com.twitter"]`. */
  readonly texts?: ReadonlyArray<string> | undefined
  /**
   * Coins by symbol (`"eth"`, `"btc"`, `"base"`) or coin type (`2147492101n`). EVM chains without an address of their
   * own fall back to the default EVM address (ENSIP-19).
   */
  readonly addresses?: ReadonlyArray<string | bigint> | undefined
  /** Read the content hash (ENSIP-7). */
  readonly contentHash?: true | undefined
  /** Read the ABI record (ENSIP-4). `contentTypes` is a bitmask of the content types to accept. */
  readonly abi?: true | { readonly contentTypes: bigint } | undefined
  /** Read the SECP256k1 public key. */
  readonly pubkey?: true | undefined
  /** Read the `name` record (ENSIP-3), which reverse resolution uses. */
  readonly nameRecord?: true | undefined
  /** ERC-165 interface IDs to read the implementers of. */
  readonly interfaces?: ReadonlyArray<Hex> | undefined
  /** Data record keys (ENSIP-24). */
  readonly data?: ReadonlyArray<string> | undefined
}

/**
 * A decoded ABI record (ENSIP-4).
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface AbiRecord {
  /** 1 for JSON, 2 for zlib-compressed JSON, 4 for CBOR, 8 for a URI. */
  readonly contentType: bigint
  /** The ABI, for JSON, zlib and CBOR records; `null` when the payload does not decode. */
  readonly abi: Abi | null
  /** The URI, for content type 8. */
  readonly uri: string | null
  /** The record's raw bytes. */
  readonly data: Hex
}

type AddressKey<C> = C extends string ? C : C extends bigint ? `${C}` : never
// A bigint literal type has no other spelling; the rule targets values.
// oxlint-disable-next-line effect/no-bigint-literals
type AddressValue<C> = C extends "eth" | 60n ? Address | null : string | null

/**
 * The records `Records.get` read, narrowed to the selection: only the selected fields exist. A record that is not set
 * is `null`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Records<S extends Selection = Selection> =
  & {
    /**
     * The resolver that answered, or `null` when the name has none. For an ENSv1 name ENSv2 serves through the ENSv1
     * bridge, it is the ENSv1 resolver behind the bridge.
     */
    readonly resolver: Address | null
  }
  & (S extends { readonly texts: ReadonlyArray<infer K extends string> }
    ? { readonly texts: { readonly [k in K]: string | null } }
    : {})
  & (S extends { readonly addresses: ReadonlyArray<infer C> }
    ? { readonly addresses: { readonly [c in C as AddressKey<c>]: AddressValue<c> } }
    : {})
  & (S extends { readonly contentHash: true } ? { readonly contentHash: ContentHash.Decoded | null } : {})
  & (S extends { readonly abi: true | { readonly contentTypes: bigint } } ? { readonly abi: AbiRecord | null } : {})
  & (S extends { readonly pubkey: true } ? { readonly pubkey: { readonly x: Hex; readonly y: Hex } | null } : {})
  & (S extends { readonly nameRecord: true } ? { readonly nameRecord: string | null } : {})
  & (S extends { readonly interfaces: ReadonlyArray<infer I extends Hex> }
    ? { readonly interfaces: { readonly [i in I]: Address | null } }
    : {})
  & (S extends { readonly data: ReadonlyArray<infer K extends string> }
    ? { readonly data: { readonly [k in K]: Hex | null } }
    : {})

/**
 * What every record read takes: the name, the block, the CCIP-Read gateways, and `strict`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ReadParameters = Ensforge.Ensforge.ReadOptions & {
  readonly name: string
  /**
   * Fail instead of answering `null`: with `ResolverError` when the name has no resolver, its resolver supports none
   * of the records or the record is not set, and with `ConfigError` (`ChainNotConfigured`) when the name lives on an
   * L2 the client does not reach.
   */
  readonly strict?: boolean | undefined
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
 * Reads a selection of records of a name in one request.
 *
 * **Details**
 *
 * - Every selected record is read in one Universal Resolver call (ENSIP-10), wildcards and CCIP-Read included.
 * - A name in an L2 namespace is read from its resolver on its L2 when the client reaches that chain.
 * - Records that are not set are `null`. Without `strict`, a name without a resolver reads as all `null`.
 * - Fails with `InputError` (`InvalidName`, `InvalidCoinType`) for invalid input.
 *
 * **Example** (Reading a profile)
 *
 * ```ts
 * import { Ensforge, Records } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const records = await Records.get(ens, { name: "nick.eth", texts: ["url", "avatar"], addresses: ["eth", "btc"] })
 * console.log(records.texts.url, records.addresses.btc)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = <const S extends Selection>(
  ens: Ensforge.Ensforge,
  options: ReadParameters & S & SignalOption
): Promise<Records<S>> => run(reads.get(ens, options), options) as Promise<Records<S>>

/**
 * Types of `Records.getAddress`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getAddress {
  /**
   * What `Records.getAddress` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters<C extends CoinType.Input | undefined = CoinType.Input | undefined> = ReadParameters & {
    /**
     * The coin: a symbol, `{ chainId }` or a coin type.
     *
     * @default "eth"
     */
    readonly coin?: C
  }

  /**
   * An `Address` for EVM coins, the coin's own format otherwise.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  // A bigint literal type has no other spelling; the rule targets values.
  // oxlint-disable-next-line effect/no-bigint-literals
  export type Value<C> = C extends undefined | "eth" | 60n | { readonly chainId: number } ? Address : string
}

/**
 * Reads one address record of a name: Ethereum's by default, or any coin's (ENSIP-9, ENSIP-11).
 *
 * **Details**
 *
 * - EVM coins return a checksummed `Address`, other coins their own format.
 * - EVM chains without an address of their own fall back to the default EVM address (ENSIP-19).
 * - It returns `null` when the record is not set, and fails with `ResolverError` (`RecordNotFound`) instead with
 *   `strict`.
 *
 * **Example** (Resolving an address)
 *
 * ```ts
 * import { Ensforge, Records } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const eth = await Records.getAddress(ens, { name: "nick.eth" })
 * const btc = await Records.getAddress(ens, { name: "nick.eth", coin: "btc" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function getAddress<const C extends CoinType.Input | undefined = undefined>(
  ens: Ensforge.Ensforge,
  options: getAddress.Parameters<C> & SignalOption & { readonly strict: true }
): Promise<getAddress.Value<C>>
export function getAddress<const C extends CoinType.Input | undefined = undefined>(
  ens: Ensforge.Ensforge,
  options: getAddress.Parameters<C> & SignalOption
): Promise<getAddress.Value<C> | null>
export function getAddress(
  ens: Ensforge.Ensforge,
  options: getAddress.Parameters & SignalOption
): Promise<string | null> {
  return run(reads.getAddress(ens, options), options)
}

/**
 * Types of `Records.getText`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getText {
  /**
   * What `Records.getText` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = ReadParameters & { readonly key: string }
}

/**
 * Reads one text record of a name.
 *
 * **Details**
 *
 * It returns `null` when the record is not set, and fails with `ResolverError` (`RecordNotFound`) instead with
 * `strict`.
 *
 * **Example** (Reading a URL)
 *
 * ```ts
 * import { Ensforge, Records } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const url = await Records.getText(ens, { name: "nick.eth", key: "url" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function getText(
  ens: Ensforge.Ensforge,
  options: getText.Parameters & SignalOption & { readonly strict: true }
): Promise<string>
export function getText(ens: Ensforge.Ensforge, options: getText.Parameters & SignalOption): Promise<string | null>
export function getText(ens: Ensforge.Ensforge, options: getText.Parameters & SignalOption): Promise<string | null> {
  return run(reads.getText(ens, options), options)
}

/**
 * Reads the content hash of a name (ENSIP-7), decoded to a URI such as `ipfs://<cid>`.
 *
 * **Details**
 *
 * It returns `null` when the record is not set, and fails with `ResolverError` (`RecordNotFound`) instead with
 * `strict`. Turn the URI into an HTTP URL with `ContentHash.toGatewayUrl`.
 *
 * **Example** (Reading a website)
 *
 * ```ts
 * import { Ensforge, Records } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const site = await Records.getContentHash(ens, { name: "vitalik.eth" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function getContentHash(
  ens: Ensforge.Ensforge,
  options: ReadParameters & SignalOption & { readonly strict: true }
): Promise<ContentHash.Decoded>
export function getContentHash(
  ens: Ensforge.Ensforge,
  options: ReadParameters & SignalOption
): Promise<ContentHash.Decoded | null>
export function getContentHash(
  ens: Ensforge.Ensforge,
  options: ReadParameters & SignalOption
): Promise<ContentHash.Decoded | null> {
  return run(reads.getContentHash(ens, options), options)
}

/**
 * Types of `Records.getAvatar`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getAvatar {
  /**
   * What `Records.getAvatar` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = ReadParameters & {
    /** The IPFS, Arweave and Swarm gateways for the image URL, instead of the client's. */
    readonly gateways?: Ensforge.Ensforge.Gateways | undefined
    /**
     * How long to wait for NFT metadata, in milliseconds.
     *
     * @default 10000
     */
    readonly timeout?: number | undefined
  }
}

/**
 * Reads the avatar of a name (ENSIP-12) as a URL a browser loads.
 *
 * **Details**
 *
 * - `http(s)` and `data:` URLs pass through. `ipfs://`, `ipns://`, `ar://` and bare CIDs go through the gateways.
 * - An NFT avatar (`eip155:<chain>/erc721:<contract>/<id>`) counts only when the name's ETH address holds the token.
 *   Its metadata is fetched and its image returned. The token is read on its own chain when the client reaches it.
 * - It returns `null` when the record is not set or the avatar does not load. With `strict` it fails instead: with
 *   `ResolverError` (`RecordNotFound`) or `GatewayError`.
 *
 * **Example** (Showing an avatar)
 *
 * ```ts
 * import { Ensforge, Records } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const avatar = await Records.getAvatar(ens, { name: "nick.eth" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function getAvatar(
  ens: Ensforge.Ensforge,
  options: getAvatar.Parameters & SignalOption & { readonly strict: true }
): Promise<string>
export function getAvatar(ens: Ensforge.Ensforge, options: getAvatar.Parameters & SignalOption): Promise<string | null>
export function getAvatar(
  ens: Ensforge.Ensforge,
  options: getAvatar.Parameters & SignalOption
): Promise<string | null> {
  return run(reads.getAvatar(ens, options), options)
}
