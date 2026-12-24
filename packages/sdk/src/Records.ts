/**
 * ENS records: addresses, texts, content hashes, ABIs and the other resolver profiles, read wherever a name lives.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import type * as EffectSchema from "effect/Schema"
import type { Abi, Address, Hex } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as CoinType from "./CoinType.ts"
import type * as ContentHash from "./ContentHash.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as EnsforgeError from "./EnsforgeError.ts"
import type * as InputError from "./InputError.ts"
import * as reads from "./internal/records/get.ts"
import * as typed from "./internal/records/typed.ts"
import * as validation from "./internal/records/validate.ts"
import { run } from "./internal/run.ts"
import * as writes from "./internal/write/write.ts"
import type * as NameError from "./NameError.ts"
import type * as ResolverError from "./ResolverError.ts"
import type * as Write from "./Write.ts"

/**
 * The standard text record keys: ENSIP-5's global keys, ENSIP-18's profile keys, and the service keys the ENS apps
 * offer.
 *
 * **Details**
 *
 * - Global keys (ENSIP-5): `avatar`, `description`, `display`, `email`, `keywords`, `mail`, `notice`, `location`,
 *   `phone`, `url`.
 * - Profile keys (ENSIP-18): `alias`, `header`, `theme`, `timezone`, `language`, `primary-contact`, and `name`, which
 *   `alias` replaces and readers still fall back to.
 * - Service keys: a username on the service whose reverse domain names the key, such as `com.github`, without `@` or
 *   URL prefixes (ENSIP-18). `eth.ens.delegate` is the name's ENS DAO delegate.
 * - Any other key is valid too: apps name their own with a reverse domain they own (`com.example.theme`).
 *
 * **Example** (Standard keys)
 *
 * ```ts import.meta.vitest
 * import { Records } from "@ensforge/sdk"
 *
 * Records.textKeys.includes("com.github") // => true
 * Records.textKeys.includes("header") // => true
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const textKeys = [
  "avatar",
  "description",
  "display",
  "email",
  "keywords",
  "mail",
  "notice",
  "location",
  "phone",
  "url",
  "alias",
  "header",
  "theme",
  "timezone",
  "language",
  "primary-contact",
  "name",
  "com.twitter",
  "com.github",
  "com.discord",
  "com.reddit",
  "com.linkedin",
  "com.instagram",
  "com.tiktok",
  "com.twitch",
  "com.mastodon",
  "org.telegram",
  "xyz.farcaster",
  "io.keybase",
  "eth.ens.delegate"
] as const

/**
 * A standard text record key, from `Records.textKeys`. Record options take any other string too.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type TextKey = typeof textKeys[number]

/**
 * Which records `Records.get` reads. Each key adds the matching field to the result.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Selection {
  /** Text record keys, such as `["url", "avatar", "com.twitter"]`. `Records.textKeys` lists the standard ones. */
  readonly texts?: ReadonlyArray<TextKey | (string & {})> | undefined
  /**
   * Coins by symbol (`"eth"`, `"btc"`, `"base"`) or coin type (`2147492101n`). EVM chains without an address of their
   * own fall back to the default EVM address (ENSIP-19). A non-EVM coin type address-encoder has no codec for reads as
   * `null`, as an address its codec cannot decode does.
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
   * of the records, or, in the one-record reads (`getText`, `getAddress`, …), the record is not set; with
   * `GatewayError` when the lookup of any selected record failed, a gateway that does not know the name
   * (`GatewayRequestFailed`, status 404) included; and with
   * `ConfigError` (`ChainNotConfigured`) when the name lives on an L2 the client does not reach.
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
 * - Records that are not set are `null`. Without `strict`, a name without a resolver, or whose gateway answers HTTP
 *   404, reads as all `null`. Other gateway failures fail the read.
 * - When a gateway answers some of the records and fails on others, the ones it failed on are `null`; with `strict`
 *   the read fails with its error. The one-record reads always fail with it.
 * - Several records of an off-chain name go to its gateway in one request.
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
 * - EVM chains without an address of their own fall back to the default EVM address (ENSIP-19). A lookup that fails
 *   says nothing about the chain's own address, so it fails the read instead of falling back.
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
    /** The IPFS, Arweave and Swarm gateways for the image URL; each one left out keeps the client's. */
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
 *   `ResolverError` (`RecordNotFound`) for no record, `ResolverError` (`RecordInvalid`) for a record that resolves
 *   to no image, such as an NFT the name's address does not hold, or `GatewayError` for metadata that does not load.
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

/**
 * Types of `Records.getHeader`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getHeader {
  /**
   * What `Records.getHeader` reads: the same options as `Records.getAvatar`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = getAvatar.Parameters
}

/**
 * Reads the header image of a name (ENSIP-18's `header` text record) as a URL a browser loads.
 *
 * **Details**
 *
 * The record has the avatar's format (ENSIP-12) and resolves as `Records.getAvatar` does: URLs pass through, storage
 * URIs go through the gateways, and an NFT counts only when the name's ETH address holds it. It returns `null` when
 * the record is not set or the image does not load. With `strict` it fails instead, as `Records.getAvatar` does: with
 * `ResolverError` (`RecordNotFound` or `RecordInvalid`) or `GatewayError`.
 *
 * **Example** (Showing a header)
 *
 * ```ts
 * import { Ensforge, Records } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const header = await Records.getHeader(ens, { name: "nick.eth" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function getHeader(
  ens: Ensforge.Ensforge,
  options: getHeader.Parameters & SignalOption & { readonly strict: true }
): Promise<string>
export function getHeader(ens: Ensforge.Ensforge, options: getHeader.Parameters & SignalOption): Promise<string | null>
export function getHeader(
  ens: Ensforge.Ensforge,
  options: getHeader.Parameters & SignalOption
): Promise<string | null> {
  return run(reads.getHeader(ens, options), options)
}

/**
 * Records to write. `null` deletes a record; a record left out stays as it is.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Changes {
  /** Text records by key. `Records.textKeys` lists the standard ones. */
  readonly texts?: Readonly<Record<string, string | null>> & { readonly [K in TextKey]?: string | null } | undefined
  /** Address records by coin symbol (`"eth"`, `"btc"`) or decimal coin type (`"2147492101"`). */
  readonly addresses?: Readonly<Record<string, string | null>> | undefined
  /** The content hash as a URI, such as `ipfs://<cid>` (ENSIP-7). */
  readonly contentHash?: string | null | undefined
  /**
   * The ABI record (ENSIP-4). An `Abi` is stored as JSON (content type 1, the default), zlib-compressed JSON (2) or
   * CBOR (4); a URI (8) is a string; hex is stored as given. `null` deletes the record of `contentType`, or every
   * content type the resolver holds when `contentType` is left out.
   */
  readonly abi?: {
    readonly contentType?: bigint | undefined
    readonly value: Abi | Hex | string | null
  } | undefined
  /** The SECP256k1 public key. PermissionedResolvers do not store one. */
  readonly pubkey?: { readonly x: Hex; readonly y: Hex } | null | undefined
  /** The `name` record (ENSIP-3), which reverse resolution reads. */
  readonly nameRecord?: string | null | undefined
  /** ERC-165 interface implementers by 4-byte interface ID. */
  readonly interfaces?: Readonly<Record<Hex, Address | null>> | undefined
  /** Data records (ENSIP-24) by key. */
  readonly data?: Readonly<Record<string, Hex | null>> | undefined
}

/**
 * Writes records of a name in one transaction, to its resolver or to another one it then points the name at.
 *
 * **Details**
 *
 * - Making the write reads nothing and never fails. Every check runs when it is prepared, simulated or sent.
 * - Every record goes in one `multicall` on the resolver. ENSv1 resolvers and the ENSv2 PermissionedResolver both
 *   work; the kind is read on chain.
 * - The records go to the resolver the name's registry holds, never to a wildcard resolver of a parent.
 * - `resolver` writes the records to that resolver, then points the name at it, in one step. `"default"` is ENSv1's
 *   public resolver, for ENSv1 names.
 * - `clear: true` deletes every record before the new ones are written. Alone, it is the clear.
 * - A name in an L2 namespace is written on its L2, to its resolver there. A Basenames or Linea name also takes
 *   `resolver` there (`"default"`: the namespace's current resolver); other L2 namespaces fail with `NameError`
 *   (`NameExternal`) for it. Linea names take only Linea's PublicResolver.
 * - An ERC-7884 resolver that takes writes through its gateway gets an off-chain step: the signer signs the write
 *   (EIP-712) and ensforge posts it to the gateway.
 * - Before signing it refuses with `AuthorizationError` (`NotOwner`, `MissingRoles`, `FuseBurned`) when the sender
 *   (the route's account with `via`, else the signer) may not write the records, and with `ResolverError`
 *   (`ResolverNotFound`, `ResolverNotDeployed`, `ResolverProfileUnsupported`) when the resolver cannot take them. Bad input fails with `InputError`
 *   (`InvalidName`, `InvalidAddress`, `InvalidCoinType`, `InvalidContentHash`, `InvalidRecordValue`).
 *
 * **Gotchas**
 *
 * - A PermissionedResolver has no public key records. `clear` there links the name to a fresh record set (it needs
 *   the `link` role).
 * - Switching to a resolver that already holds records for the name starts it on a fresh record set, as
 *   `clear: true` would; `clear: false` keeps them. A resolver that cannot clear keeps them, with the warning
 *   `RECORDS_MAY_REMAIN`.
 * - A name without records of its own on a PermissionedResolver reads the resolver's default record. The first write
 *   gives the name its own, so the default's other records no longer show. The plan warns with `RECORDS_NOT_COPIED`;
 *   write the ones to keep in the same call.
 * - An ERC-7884 resolver that takes writes on another chain cannot take them in the write that switches to it: that
 *   fails with `InputError` (`InvalidArgument`). Switch with `Resolver.set` first, then write the records.
 * - A resolver that keeps its records off-chain through EIP-3668 or ERC-5559 takes no writes: sending fails with
 *   `ResolverError` `ResolverOffchain`.
 *
 * **Example** (Updating a profile)
 *
 * ```ts import.meta.vitest
 * import { Records, Write } from "@ensforge/sdk"
 *
 * const write = Records.set({
 *   name: "nick.eth",
 *   texts: { url: "https://nick.eth.limo", description: null },
 *   addresses: { eth: "0x225f137127d9067788314bc7fcc1f36746a3c3B5" }
 * })
 *
 * write.operation // => "Records.set"
 * Write.isWrite(write) // => true
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const set = (options: set.Options): Write.Write<void, set.ErrorType> =>
  // Reads fail with `ChainError` and `ConfigError` too, which every send names (`Write.SendError`).
  writes.make<void, EnsforgeError.EnsforgeError>({
    options,
    operation: "Records.set",
    // The planner loads with the first write, so reads never pay for it.
    plan: (context) =>
      Effect.flatMap(
        Effect.promise(() => import("./internal/records/set.ts")),
        (planner) => planner.plan(options, context)
      ),
    value: () => undefined,
    explain: [(input) =>
      Effect.flatMap(
        Effect.promise(() => import("./internal/records/set.ts")),
        (planner) => planner.explainRevert(options)(input)
      )],
    contractKind: "resolver"
  }) as Write.Write<void, set.ErrorType>

/**
 * Types of `Records.set`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace set {
  /**
   * Options for `Records.set`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options extends Changes {
    readonly name: string
    /**
     * Delete every record before writing the new ones.
     *
     * @default true when `resolver` switches to one that already holds records for the name
     */
    readonly clear?: boolean | undefined
    /**
     * Write to this resolver and point the name at it. `"default"` is the deployment's public resolver (ENSv1 names) or
     * the namespace's current resolver (Basenames and Linea names).
     */
    readonly resolver?: Address | "default" | undefined
  }

  /**
   * What `Records.set` fails with beyond the failures every send can have (`Write.SendError`).
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | InputError.InputError
    | NameError.NameError
    | ResolverError.ResolverError
    | AuthorizationError.AuthorizationError
}

/**
 * Checks record values as `Records.set` does before it reads the chain, so a form refuses what the write would.
 *
 * **Details**
 *
 * - It runs the checks of `Records.set` on the values: coins, addresses in each coin's format, the content hash, the
 *   ABI record and its content type, the public key, interface IDs and implementers, and data bytes.
 * - It resolves to the changes as given, and rejects with the `InputError` the write would fail with:
 *   `InvalidCoinType`, `InvalidAddress`, `InvalidContentHash` or `InvalidRecordValue`.
 * - It checks values only: `Records.set` also refuses a write with nothing in it, and what the name and its resolver
 *   allow once it reads the chain.
 * - A non-EVM coin's codec and the content hash codecs load on first use, so it returns a `Promise`.
 *
 * **Example** (Checking a form)
 *
 * ```ts import.meta.vitest
 * import { Records } from "@ensforge/sdk"
 *
 * const changes = await Records.validate({ texts: { url: "https://nick.eth.limo" }, addresses: { btc: null } })
 * changes.texts?.url // => "https://nick.eth.limo"
 *
 * const error = await Records.validate({ addresses: { eth: "0x1234" } }).catch((error) => error)
 * error.reason._tag // => "InvalidAddress"
 * ```
 *
 * @stability stable
 * @category validation
 * @since 1.3.0
 */
export const validate = (changes: Changes): Promise<Changes> => run(validation.validate(changes))

/**
 * The records a `Records.Schema` declares, each with how its value is typed.
 *
 * **Details**
 *
 * - `texts`: text record keys, each with an Effect `Schema` codec from the app's type to the stored string.
 * - `addresses`: coins by symbol (`"eth"`, `"btc"`) or decimal coin type (`"2147492101"`), read and written as
 *   addresses.
 * - `contentHash`: the content hash (ENSIP-7).
 * - `data`: data record keys (ENSIP-24), each with a codec from the app's type to the stored bytes.
 *
 * Codecs run synchronously and need no services.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface SchemaFields {
  readonly texts?: { readonly [key: string]: EffectSchema.Codec<unknown, string> } | undefined
  readonly addresses?: { readonly [coin: string]: true } | undefined
  readonly contentHash?: true | undefined
  readonly data?: { readonly [key: string]: EffectSchema.Codec<unknown, Hex> } | undefined
}

/**
 * An app's own records, declared once and read and written with their types: `Records.getTyped` decodes them and
 * `Records.setTyped` encodes them.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Schema<F extends SchemaFields = SchemaFields> {
  /** The records the schema declares. */
  readonly fields: F
  /** The `Records.get` selection that reads them, for `Records.get` and prefetching. */
  readonly selection: Selection
}

/**
 * The records of a `Records.Schema`, decoded: each declared record with its type, or `null` when it is not set.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Typed<S extends Schema> = S extends Schema<infer F> ?
    & {
      /** The resolver that answered, or `null` when the name has none. */
      readonly resolver: Address | null
    }
    & (F extends { readonly texts: infer T extends Readonly<Record<string, EffectSchema.Codec<unknown, string>>> }
      ? { readonly texts: { readonly [K in keyof T]: T[K]["Type"] | null } }
      : {})
    & (F extends { readonly addresses: infer A extends Readonly<Record<string, true>> }
      ? { readonly addresses: { readonly [K in keyof A]: K extends "eth" | "60" ? Address | null : string | null } }
      : {})
    & (F extends { readonly contentHash: true } ? { readonly contentHash: ContentHash.Decoded | null } : {})
    & (F extends { readonly data: infer D extends Readonly<Record<string, EffectSchema.Codec<unknown, Hex>>> }
      ? { readonly data: { readonly [K in keyof D]: D[K]["Type"] | null } }
      : {})
  : never

/**
 * Changes to the records of a `Records.Schema`, typed: `null` deletes a record, and a record left out stays as it is.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type TypedChanges<S extends Schema> = S extends Schema<infer F> ?
    & (F extends { readonly texts: infer T extends Readonly<Record<string, EffectSchema.Codec<unknown, string>>> }
      ? { readonly texts?: { readonly [K in keyof T]?: T[K]["Type"] | null | undefined } | undefined }
      : {})
    & (F extends { readonly addresses: infer A extends Readonly<Record<string, true>> }
      ? { readonly addresses?: { readonly [K in keyof A]?: string | null | undefined } | undefined }
      : {})
    & (F extends { readonly contentHash: true } ? { readonly contentHash?: string | null | undefined } : {})
    & (F extends { readonly data: infer D extends Readonly<Record<string, EffectSchema.Codec<unknown, Hex>>> }
      ? { readonly data?: { readonly [K in keyof D]?: D[K]["Type"] | null | undefined } | undefined }
      : {})
  : never

/**
 * Declares an app's own records with Effect `Schema` codecs, to read and write them with their types.
 *
 * **Details**
 *
 * - Each text record takes a codec whose encoded side is the stored string: `Schema.String`, a branded or checked
 *   string, or `Schema.fromJsonString(…)` for JSON. Each data record takes one whose encoded side is hex bytes.
 * - Read the records with `Records.getTyped`, write them with `Records.setTyped`. `Records.decodeTyped` and
 *   `Records.encodeTyped` do the same on records you already hold.
 * - `selection` is the `Records.get` selection the schema reads, for prefetching or a combined read.
 *
 * **Example** (An app's settings)
 *
 * ```ts import.meta.vitest
 * import { Records } from "@ensforge/sdk"
 * import { Schema } from "effect"
 *
 * const Settings = Schema.Struct({ theme: Schema.Literals(["light", "dark"]) })
 * const Profile = Records.schema({
 *   texts: { url: Schema.String, "com.example.settings": Schema.fromJsonString(Settings) },
 *   addresses: { eth: true }
 * })
 *
 * Profile.selection // => { texts: ["url", "com.example.settings"], addresses: ["eth"] }
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const schema = <const F extends SchemaFields>(fields: F): Schema<F> => typed.make(fields)

/**
 * Types of `Records.decodeTyped`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace decodeTyped {
  /**
   * Records as `Records.get` reads them: what `Records.decodeTyped` decodes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Input {
    readonly resolver: Address | null
    readonly texts?: Readonly<Record<string, string | null>> | undefined
    readonly addresses?: Readonly<Record<string, string | null>> | undefined
    readonly contentHash?: ContentHash.Decoded | null | undefined
    readonly data?: Readonly<Record<string, Hex | null>> | undefined
  }
}

/**
 * Decodes records read for a `Records.Schema` into its types.
 *
 * **Details**
 *
 * - `records` holds at least the schema's `selection`, as `Records.get` read it. A record that is not set stays
 *   `null`.
 * - Fails with `ResolverError` (`RecordInvalid`) for a record its codec does not decode, with the `SchemaError` as
 *   its cause.
 *
 * **Example** (Decoding a read)
 *
 * ```ts import.meta.vitest
 * import { Records } from "@ensforge/sdk"
 * import { Result, Schema } from "effect"
 *
 * const Profile = Records.schema({ texts: { "com.example.level": Schema.FiniteFromString } })
 *
 * const decoded = Records.decodeTyped(Profile, { resolver: null, texts: { "com.example.level": "3" } })
 * Result.getOrThrow(decoded).texts["com.example.level"] // => 3
 *
 * const invalid = Records.decodeTyped(Profile, { resolver: null, texts: { "com.example.level": "high" } })
 * Result.isFailure(invalid) // => true
 * ```
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decodeTyped = <S extends Schema>(
  schema: S,
  records: decodeTyped.Input
): Result.Result<Typed<S>, ResolverError.ResolverError> =>
  typed.decode(schema, records, { operation: "Records.decodeTyped" })

/**
 * Encodes typed changes to the records of a `Records.Schema` into `Records.Changes`, for `Records.set` or
 * `Records.validate`.
 *
 * **Details**
 *
 * Fails with `InputError` (`InvalidRecordValue`) for a value its codec does not encode, with the `SchemaError` as its
 * cause, and for a record the schema does not declare.
 *
 * **Example** (Encoding settings)
 *
 * ```ts import.meta.vitest
 * import { Records } from "@ensforge/sdk"
 * import { Result, Schema } from "effect"
 *
 * const Settings = Schema.Struct({ theme: Schema.String })
 * const Profile = Records.schema({ texts: { "com.example.settings": Schema.fromJsonString(Settings) } })
 *
 * const changes = Records.encodeTyped(Profile, { texts: { "com.example.settings": { theme: "dark" } } })
 * Result.getOrThrow(changes) // => { texts: { "com.example.settings": "{\"theme\":\"dark\"}" } }
 * ```
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encodeTyped = <S extends Schema>(
  schema: S,
  changes: TypedChanges<S>
): Result.Result<Changes, InputError.InputError> => typed.encode(schema, changes, { operation: "Records.encodeTyped" })

/**
 * Types of `Records.getTyped`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getTyped {
  /**
   * What `Records.getTyped` reads: a name and the schema of its records.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters<S extends Schema = Schema> = ReadParameters & { readonly schema: S }
}

/**
 * Reads the records a `Records.Schema` declares and decodes them into its types.
 *
 * **Details**
 *
 * - It reads the schema's `selection` in one request, as `Records.get` does, then decodes it as
 *   `Records.decodeTyped` does. A record that is not set is `null`.
 * - Fails with `ResolverError` (`RecordInvalid`) for a record its codec does not decode, and with what
 *   `Records.get` fails with.
 *
 * **Example** (Reading an app's settings)
 *
 * ```ts
 * import { Ensforge, Records } from "@ensforge/sdk"
 * import { Schema } from "effect"
 * import { mainnet } from "viem/chains"
 *
 * const Profile = Records.schema({
 *   texts: { "com.example.settings": Schema.fromJsonString(Schema.Struct({ theme: Schema.String })) },
 *   addresses: { eth: true }
 * })
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const profile = await Records.getTyped(ens, { name: "nick.eth", schema: Profile })
 * profile.texts["com.example.settings"]?.theme // string | undefined
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getTyped = <S extends Schema>(
  ens: Ensforge.Ensforge,
  options: getTyped.Parameters<S> & SignalOption
): Promise<Typed<S>> => run(typed.get(ens, options), options)

/**
 * Types of `Records.setTyped`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace setTyped {
  /**
   * Options for `Records.setTyped`: those of `Records.set`, with the records typed by a schema.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options<S extends Schema = Schema> {
    readonly name: string
    readonly schema: S
    /** The records to write, typed by the schema. `null` deletes a record. */
    readonly records: TypedChanges<S>
    /** As in `Records.set`. */
    readonly clear?: boolean | undefined
    /** As in `Records.set`. */
    readonly resolver?: Address | "default" | undefined
  }
}

/**
 * Writes records a `Records.Schema` declares, encoded from their types: a `Records.set` write.
 *
 * **Details**
 *
 * - It encodes `records` as `Records.encodeTyped` does, then writes them as `Records.set` does, with its checks and
 *   plan.
 * - A value its codec does not encode fails the write with `InputError` (`InvalidRecordValue`) when it is prepared,
 *   simulated or sent; making the write never fails.
 *
 * **Example** (Saving an app's settings)
 *
 * ```ts import.meta.vitest
 * import { Records } from "@ensforge/sdk"
 * import { Schema } from "effect"
 *
 * const Profile = Records.schema({
 *   texts: { "com.example.settings": Schema.fromJsonString(Schema.Struct({ theme: Schema.String })) }
 * })
 *
 * const write = Records.setTyped({
 *   name: "nick.eth",
 *   schema: Profile,
 *   records: { texts: { "com.example.settings": { theme: "dark" } } }
 * })
 *
 * write.operation // => "Records.set"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setTyped = <S extends Schema>(options: setTyped.Options<S>): Write.Write<void, set.ErrorType> => {
  const { records, schema: recordSchema, ...rest } = options

  return Result.match(typed.encode(recordSchema, records, { operation: "Records.set", ensName: options.name }), {
    onSuccess: (changes) => set({ ...rest, ...changes }),
    onFailure: (error) =>
      writes.make<void, set.ErrorType>({
        options: rest,
        operation: "Records.set",
        plan: () => Effect.fail(error),
        value: () => undefined,
        contractKind: "resolver"
      })
  })
}
