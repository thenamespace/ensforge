/**
 * Resolvers: what kind a resolver is, who may write to it, and the record profiles it supports; and the writes that
 * set, link, deploy and upgrade them.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import type { Address, Hex } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as IndexerError from "./IndexerError.ts"
import type * as InputError from "./InputError.ts"
import * as reads from "./internal/resolver/get.ts"
import { run } from "./internal/run.ts"
import * as writes from "./internal/write/write.ts"
import type * as NameError from "./NameError.ts"
import type * as Records from "./Records.ts"
import type * as ResolverError from "./ResolverError.ts"
import type * as Role from "./Role.ts"
import type * as WalletError from "./WalletError.ts"
import type * as Write from "./Write.ts"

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

/**
 * The records a name's resolver holds that a copy carries to another resolver, as `Resolver.set` with
 * `records: "copy"` writes them.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface RecordCopy {
  /** The resolver the records are read from: the name's own. `null` when it has none, and nothing is copied. */
  readonly resolver: Address | null
  /** The records the copy writes, as `Records.set` takes them. */
  readonly records: Records.Changes
  /**
   * Keys the copy leaves behind, in the indexer's spelling (`text:url`, `addr:60`, `contenthash`, `pubkey`): records
   * the resolver serves only off-chain, values no codec decodes or writes back, public keys and keys of unknown kinds.
   */
  readonly notCopied: ReadonlyArray<string>
  /**
   * Whether the copy sees every record: an indexer listed every key, and the resolver keeps its records on chain.
   * Without an indexer only the common keys are read. An ENSIP-10 or DNS resolver may answer from a gateway, which no
   * copy reads.
   */
  readonly complete: boolean
}

/**
 * Types of `Resolver.getRecordCopy`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getRecordCopy {
  /**
   * What `Resolver.getRecordCopy` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & { readonly name: string }
}

/**
 * Reads what `Resolver.set` with `records: "copy"` would copy from a name's resolver, to show before switching.
 *
 * **Details**
 *
 * - The keys come from the indexer's record inventory, and each value from the name's own resolver, never through a
 *   CCIP-Read gateway. Without an indexer it reads the common keys only, and `complete` is `false`.
 * - A key that cannot be carried over is in `notCopied`, such as a public key. A resolver that may answer from a
 *   gateway makes the copy incomplete: its off-chain records cannot be read.
 * - EVM chains that only answer with the default EVM address (ENSIP-19) are left out: the copy carries the default. A
 *   resolver without that fallback gets their addresses written out by `Resolver.set`.
 * - A name without a resolver of its own has nothing to copy: `resolver` is `null`.
 *
 * **Example** (Previewing a copy)
 *
 * ```ts
 * import { Ensforge, Resolver } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const copy = await Resolver.getRecordCopy(ens, { name: "nick.eth" })
 * console.log(copy.records.texts, copy.notCopied)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getRecordCopy = (
  ens: Ensforge.Ensforge,
  options: getRecordCopy.Parameters & SignalOption
): Promise<RecordCopy> =>
  run(
    Effect.flatMap(
      Effect.promise(() => import("./internal/resolver/recordCopy.ts")),
      (copies) => copies.getRecordCopy(ens, options)
    ),
    options
  )

/**
 * Types of `Resolver.set`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace set {
  /**
   * What `Resolver.set` changes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /**
     * The resolver's address; `"default"`, the deployment's public resolver (ENSv1 names) or the namespace's current
     * resolver (Basenames and Linea names); `null` removes it.
     */
    readonly resolver: Address | "default" | null
    /** Accept an address without code, such as a resolver deployed later at a known address. */
    readonly allowNonContract?: boolean | undefined
    /**
     * What happens to the name's records. `"keep"` writes none: the name resolves to what the new resolver holds for
     * it. `"copy"` first writes the current resolver's records on the new one, replacing any it held for the name.
     * `"clear"` first deletes the new resolver's records for the name.
     *
     * @default "keep"
     */
    readonly records?: "keep" | "copy" | "clear" | undefined
    /**
     * With `records: "copy"`, copy what can be read when some records cannot be: off-chain records, keys no indexer
     * lists, or every key but the common ones without an indexer. The plan warns about what stays behind.
     */
    readonly allowIncompleteRecords?: boolean | undefined
  }

  /**
   * What planning `Resolver.set` fails with.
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
    | ConfigError.ConfigError
    | IndexerError.IndexerError
}

/**
 * Points a name at a resolver, or removes its resolver, keeping, copying or clearing its records.
 *
 * **Details**
 *
 * - `"default"` is ENSv1's public resolver. An ENSv2 name fails with `NameError` (`UnsupportedProtocol`): give it a
 *   resolver of its own, such as one from `Resolver.deploy`.
 * - An address without code fails with `ResolverError` (`ResolverNotDeployed`) unless `allowNonContract` is set: a
 *   name pointed at it resolves nothing. `allowNonContract` applies only with `records: "keep"`: a copy or a clear
 *   needs a deployed resolver.
 * - An account that may not change the name's resolver fails with `AuthorizationError` before anything is signed.
 * - The name must be registered: an expired, reserved or unregistered name fails with `NameError`.
 * - A Basenames or Linea name is pointed at a resolver on its L2, so the plan's `chainId` is the L2's and the client
 *   must reach it. Names of other L2 namespaces fail with `NameError` (`NameExternal`).
 * - `records: "copy"` and `"clear"` write on the new resolver and switch the name to it in one step, records first,
 *   so the name never resolves to an empty profile. Like `Records.set` with `resolver`.
 *
 * **Gotchas**
 *
 * - Linea names resolve from Ethereum only through Linea's PublicResolver: any other resolver fails with
 *   `ConfigError` (`UnsupportedOnDeployment`).
 * - A Linea name that burned `cannotSetResolver` fails with `AuthorizationError` (`FuseBurned`).
 * - The signer must be able to write records on the new resolver: on a PermissionedResolver it needs the setter roles,
 *   and ENSv2's PublicResolver takes records only for names the NameWrapper knows. Otherwise the plan fails with
 *   `AuthorizationError` or `ResolverError` (`ResolverProfileUnsupported`) before anything is signed.
 * - The copy reads the keys an indexer lists from the current resolver itself, never through a CCIP-Read gateway.
 *   Records it cannot read, a resolver that may serve records off-chain (an ENSIP-10 or DNS resolver), keys no indexer
 *   lists, or no indexer at all fail with `InputError` (`RecordsUnknown`) unless `allowIncompleteRecords`.
 * - Copying to the resolver the name already uses fails with `InputError` (`InvalidArgument`). Removing the resolver
 *   (`null`) takes only `records: "keep"`.
 *
 * **Example** (Removing a resolver)
 *
 * ```ts import.meta.vitest
 * import { Resolver, Write } from "@ensforge/sdk"
 *
 * const write = Resolver.set({ name: "alice.eth", resolver: null })
 *
 * write.operation // => "Resolver.set"
 * Write.isWrite(write) // => true
 * ```
 *
 * **Example** (Sending it)
 *
 * ```ts
 * import { Ensforge, Resolver, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * await Write.send(ens, Resolver.set({ name: "alice.eth", resolver: "default" }))
 * ```
 *
 * **Example** (Moving a profile to a new resolver)
 *
 * ```ts
 * import { Ensforge, Resolver, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * await Write.send(ens, Resolver.set({ name: "alice.eth", resolver: "default", records: "copy" }))
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const set = (options: set.Options): Write.Write<void, set.ErrorType> =>
  writes.lazy(
    "Resolver.set",
    options,
    () => import("./internal/resolver/set.ts").then((planner) => planner.set(options))
  ) as Write.Write<void, set.ErrorType>

/**
 * Types of `Resolver.link`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace link {
  /**
   * What `Resolver.link` changes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /**
     * The record set to share: another name's on the same resolver, or a record set by ID. `null` gives the name an
     * empty record set of its own.
     */
    readonly to: string | { readonly recordId: bigint } | null
  }

  /**
   * What planning `Resolver.link` fails with.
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
    | ConfigError.ConfigError
}

/**
 * Points a name at another name's record set on its PermissionedResolver, or unlinks it.
 *
 * **Details**
 *
 * - Linked names share one record set: a change to its records shows on every name linked to it.
 * - Unlinking (`to: null`) gives the name a new, empty record set.
 * - The name's resolver must be a PermissionedResolver: otherwise `ResolverError` (`ResolverNotFound`,
 *   `ResolverProfileUnsupported`).
 * - A target without records on that resolver fails with `InputError` (`InvalidArgument`).
 *
 * **Example** (Sharing records)
 *
 * ```ts import.meta.vitest
 * import { Resolver } from "@ensforge/sdk"
 *
 * Resolver.link({ name: "app.alice.eth", to: "alice.eth" }).operation // => "Resolver.link"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const link = (options: link.Options): Write.Write<void, link.ErrorType> =>
  writes.lazy(
    "Resolver.link",
    options,
    () => import("./internal/resolver/link.ts").then((planner) => planner.link(options))
  ) as Write.Write<void, link.ErrorType>

/**
 * Types of `Resolver.deploy`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace deploy {
  /**
   * What `Resolver.deploy` deploys.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** A name to point at the new resolver in the same plan. */
    readonly name?: string | undefined
    /** Records of `name`, written while the resolver initializes. */
    readonly records?: Omit<Records.Changes, "pubkey"> | undefined
    /** Gets every role. The signer by default. */
    readonly owner?: Address | undefined
    /** More accounts and the resolver roles they get at its root, as names or a bitmap. */
    readonly grants?:
      | ReadonlyArray<{ readonly account: Address; readonly roles: ReadonlyArray<Role.ResolverName> | bigint }>
      | undefined
    /** Picks the resolver's address with the deploying account. Random by default. */
    readonly salt?: bigint | undefined
  }

  /**
   * What `Resolver.deploy` returns once sent.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Value {
    /** The new resolver's address. */
    readonly resolver: Address
  }

  /**
   * What planning `Resolver.deploy` fails with.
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
    | ConfigError.ConfigError
    | WalletError.WalletError
}

/**
 * Deploys an ENSv2 PermissionedResolver through the VerifiableFactory, optionally with records, and points a name at
 * it.
 *
 * **Details**
 *
 * - The resolver's address is known before sending: it is in `plan.deploys`, and the result's `value.resolver`.
 * - `owner` gets every role (`Role.all`); `grants` add more accounts.
 * - With `name`, `records` are written while the resolver initializes, and the name is pointed at it in the same plan.
 * - Fails with `ConfigError` (`UnsupportedOnDeployment`) on a deployment without ENSv2.
 *
 * **Gotchas**
 *
 * - Through `via`, the route's account deploys the resolver. When `owner` is the signer, the route's account gets every
 *   role too; otherwise only `owner` does.
 * - The address depends on the deploying account and `salt`: send the plan from the account it was prepared for. A
 *   `salt` that account already used fails with `InputError` (`SaltTaken`), whose `address` is the existing resolver.
 *
 * **Example** (A resolver for a name)
 *
 * ```ts import.meta.vitest
 * import { Resolver } from "@ensforge/sdk"
 *
 * const write = Resolver.deploy({ name: "alice.eth", records: { texts: { url: "https://alice.dev" } } })
 *
 * write.operation // => "Resolver.deploy"
 * ```
 *
 * **Example** (Reading the new address)
 *
 * ```ts
 * import { Ensforge, Resolver, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * const { value } = await Write.send(ens, Resolver.deploy({ name: "alice.eth" }))
 * console.log(value.resolver)
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const deploy = (options: deploy.Options = {}): Write.Write<deploy.Value, deploy.ErrorType> =>
  writes.lazy(
    "Resolver.deploy",
    options,
    () => import("./internal/resolver/deployWrite.ts").then((planner) => planner.deploy(options))
  ) as Write.Write<deploy.Value, deploy.ErrorType>

/**
 * Types of `Resolver.upgrade`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace upgrade {
  /**
   * What `Resolver.upgrade` changes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /** The implementation to run. The deployment's current PermissionedResolver implementation by default. */
    readonly implementation?: Address | undefined
  }

  /**
   * What planning `Resolver.upgrade` fails with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | InputError.InputError
    | ResolverError.ResolverError
    | AuthorizationError.AuthorizationError
    | ConfigError.ConfigError
}

/**
 * Upgrades a name's PermissionedResolver to another implementation.
 *
 * **Details**
 *
 * - The target must accept an upgrade from the resolver's current implementation (`canUpgradeFrom`): otherwise
 *   `InputError` (`UpgradeNotApproved`). Upgrading to the implementation it already runs is `InvalidArgument`.
 * - The name's resolver must be a PermissionedResolver: otherwise `ResolverError` (`ResolverNotFound`,
 *   `ResolverProfileUnsupported`).
 * - The upgrade changes the resolver of every name on it, not only `name`.
 *
 * **Example** (Upgrading to the latest implementation)
 *
 * ```ts import.meta.vitest
 * import { Resolver } from "@ensforge/sdk"
 *
 * Resolver.upgrade({ name: "alice.eth" }).operation // => "Resolver.upgrade"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const upgrade = (options: upgrade.Options): Write.Write<void, upgrade.ErrorType> =>
  writes.lazy(
    "Resolver.upgrade",
    options,
    () => import("./internal/resolver/upgrade.ts").then((planner) => planner.upgrade(options))
  ) as Write.Write<void, upgrade.ErrorType>
