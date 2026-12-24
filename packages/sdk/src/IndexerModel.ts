/**
 * What indexer reads answer: names, events, records, permissions, registries, resolvers and the indexer's health,
 * each with the chain state it was read at.
 *
 * **Details**
 *
 * Types only. Every answer is the same whichever indexer gave it; `indexer` says which one did. Fields an indexer
 * does not serve are `null`.
 *
 * @stability stable
 * @since 1.3.0
 */
import type { Address, Hex } from "viem"

import type * as Event from "./Event.ts"

/**
 * A naming system an indexer serves: ENS, or Basenames (`*.base.eth`, on Base).
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Namespace = "ens" | "basenames"

/**
 * Which ENS protocol holds a name: `ensV0` is the pre-2020 registry, `ensV1` the ENSv1 registry, `ensV2` an ENSv2
 * registry.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Authority = "ensV0" | "ensV1" | "ensV2"

/**
 * How much of an answer the indexer could give. A `partial` or `unsupported` answer says why in `unsupportedReason`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Completeness = "full" | "partial" | "unsupported"

/**
 * A name's registration lifecycle.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type NameStatus = "active" | "expired" | "released" | "unregistered"

/**
 * The outcome of one answer inside a result: a record, a primary name, a lookup input.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type AnswerStatus = "ok" | "notFound" | "invalidName" | "mismatch" | "unsupported" | "stale" | "failed"

/**
 * How an address relates to a name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Relation = "owner" | "manager" | "roleHolder" | "resolvesTo" | "formerOwner"

/**
 * A contract on a chain.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ContractRef {
  readonly chainId: number
  readonly address: Address
}

/**
 * The chain state an answer was read at.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Snapshot {
  readonly chainId: number
  readonly blockNumber: bigint
  readonly blockHash: Hex
  /** Unix seconds. */
  readonly timestamp: bigint
}

/**
 * What every indexer answer carries besides its data.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Meta {
  /** The snapshot of the answer's main chain, or `null` when the indexer reports none. */
  readonly asOf: Snapshot | null
  /** Every chain the answer read, by chain id. */
  readonly snapshots: { readonly [chainId: number]: Snapshot }
  /** Pass it back as `at: { token }` to read the same snapshot again; `null` when the indexer has no snapshots. */
  readonly asOfToken: string | null
  readonly completeness: Completeness
  /** Why the answer is partial or unsupported. */
  readonly unsupportedReason: string | null
  /** Fields the indexer could not fill. */
  readonly unsupportedFields: ReadonlyArray<string>
  /** Whether the indexer answered from its index or by reading the chain. */
  readonly origin: "indexed" | "verified" | null
  /** The id of the indexer that answered, such as `"bigname"`. */
  readonly indexer: string
}

/**
 * One answer with its `Meta`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Result<A> = A & Meta

/**
 * One page of a list, with its `Meta`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Page<A> extends Meta {
  readonly items: ReadonlyArray<A>
  /** Pass it as `cursor` for the next page; `null` on the last page. */
  readonly cursor: string | null
  readonly hasMore: boolean
  /**
   * The total across pages, when the indexer counts it: subnames up to 10,000, an address's names up to 1,000, and
   * with `includeTotal`, an address's names up to 10,000 and history.
   */
  readonly totalCount: number | null
}

/**
 * A name's ENSv1 facts: its ENSv1 resolver and NameWrapper state.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface EnsV1Facts {
  readonly resolver: ContractRef | null
  readonly expiresAt: bigint | null
  readonly wrapperState: "wrapped" | "emancipated" | "locked" | "lapsed" | "unwrapped" | "unknown" | null
  readonly wrapperExpiresAt: bigint | null
  /** The NameWrapper fuses, as a bitmap. */
  readonly wrapperFuses: number | null
}

/**
 * A name as lists answer it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface IndexedName {
  /** The normalized name; unknown labels appear as `[labelhash]`. */
  readonly name: string
  readonly displayName: string
  readonly namespace: string
  readonly node: Hex
  readonly status: NameStatus | null
  readonly authority: Authority | null
  /** The token holder (ENSv2) or registrant; `null` when unowned or not reported. */
  readonly owner: Address | null
  /** The ENSv1 registry owner (controller). */
  readonly manager: Address | null
  /** Unix seconds of the current registration. Indexers count registrations differently. */
  readonly registeredAt: bigint | null
  /** Unix seconds the name first appeared. */
  readonly createdAt: bigint | null
  /** Unix seconds, exact above 2^53; `null` with `expiryReason` saying why. */
  readonly expiresAt: bigint | null
  readonly graceEndsAt: bigint | null
  /** Why `expiresAt` is `null`: the name never expires, its parent never set an expiry, or it was released. */
  readonly expiryReason: "noExpiry" | "notSet" | "released" | null
  readonly ensV1: EnsV1Facts | null
}

/**
 * A name's records as the indexer has seen them, as `getName` and `lookup` answer them.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface IndexedProfile {
  readonly texts: { readonly [key: string]: string }
  /** Addresses by decimal coin type, encoded as the chain writes them. */
  readonly addresses: { readonly [coinType: string]: string }
  readonly contentHash: Hex | null
  /** The `name` record (ENSIP-3) of reverse names. */
  readonly name: string | null
  /** Every text key ever set, cleared ones included. */
  readonly textKeys: ReadonlyArray<string>
  /** Every coin type ever set, cleared ones included. */
  readonly coinTypes: ReadonlyArray<string>
}

/**
 * One name in full.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface IndexedNameDetail extends IndexedName {
  readonly chainId: number | null
  /** The indexer's handle for the current registration: opaque, and different between indexers. */
  readonly registrationId: string | null
  readonly tokenId: bigint | null
  readonly resolver: ContractRef | null
  /** The ENSv2 registry of the name's children. */
  readonly subregistry: ContractRef | null
  /** The ETH address the name resolves to. */
  readonly primaryAddress: Address | null
  readonly migratedAt: bigint | null
  /** The name an alias path reaches, when the query named an alias. */
  readonly canonicalName: string | null
  /** Why the name does not resolve, such as `no_live_ens_v2_entry`. */
  readonly unresolvableReason: string | null
  readonly records: IndexedProfile | null
  readonly recordCount: number | null
  readonly subnameCount: number | null
}

/**
 * A name an address is related to.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface AddressName extends IndexedName {
  readonly relations: ReadonlyArray<Relation>
  /** Whether it is the address's primary name. */
  readonly isPrimary: boolean
  readonly migratedAt: bigint | null
  readonly recordCount: number | null
  readonly subnameCount: number | null
}

/**
 * A direct child of a name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Subname extends IndexedName {
  readonly labelhash: Hex | null
  readonly subnameCount: number | null
  readonly subregistry: ContractRef | null
}

/**
 * A name from `getNamesByExpiry`, with the window it matched.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ExpiringName extends IndexedName {
  /** The index into `windows` (or `graceWindows`) that matched. */
  readonly windowIndex: number | null
}

/**
 * One event of an indexer's history, in the vocabulary of `Event`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface IndexedEvent {
  readonly id: string
  readonly type: Event.Type
  /** What happened; present when the event data was asked for (`includeData`). */
  readonly action: Event.Action | null
  /** The indexer's event kind, such as `RegistrationGranted`. */
  readonly kind: string | null
  /** The name the event is about; `null` when the indexer does not say. */
  readonly name: string | null
  readonly namespace: string
  /** Whether the event is about the name or one of its children. */
  readonly subject: "name" | "child" | null
  readonly registrationId: string | null
  readonly contract: Address | null
  readonly blockNumber: bigint | null
  readonly timestamp: bigint | null
  readonly transactionHash: Hex | null
  readonly logIndex: number | null
  /** The event's details with camelCase keys, when asked for with `includeData`. */
  readonly data: { readonly [key: string]: unknown } | null
}

/**
 * One record answer of `getRecords`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface RecordAnswer {
  readonly status: AnswerStatus
  readonly value: string | null
  readonly reason: string | null
}

/**
 * A name's records from `getRecords`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface IndexedRecords {
  readonly namespace: string
  readonly resolver: ContractRef | null
  readonly texts: { readonly [key: string]: string }
  /** Addresses by decimal coin type. */
  readonly addresses: { readonly [coinType: string]: string }
  readonly contentHash: Hex | null
  /** Every answer by record key (`text:avatar`, `addr:60`, `contenthash`), failures included. */
  readonly answers: { readonly [key: string]: RecordAnswer }
  /**
   * Every record key the resolver has seen for the name: `keys` are set, `unsetKeys` were cleared, and
   * `unsupportedKeys` cannot be read through the indexer.
   */
  readonly inventory: {
    readonly keys: ReadonlyArray<string>
    readonly unsetKeys: ReadonlyArray<string>
    readonly unsupportedKeys: ReadonlyArray<string>
  } | null
}

/**
 * One primary name answer.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface PrimaryNameAnswer {
  readonly source: "indexed" | "verified"
  readonly status: AnswerStatus
  readonly name: string | null
  readonly reason: string | null
}

/**
 * An address's primary name from `getPrimaryName`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface IndexedPrimaryName {
  readonly address: Address
  readonly coinType: bigint
  readonly namespace: string
  /** The primary name: the verified one when the indexer verified it, otherwise the indexed one. */
  readonly name: string | null
  /** Which answer `name` came from. */
  readonly source: "indexed" | "verified" | null
  readonly answers: ReadonlyArray<PrimaryNameAnswer>
}

/**
 * One input's answer from `lookup`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface LookupResult {
  readonly input: string
  readonly kind: "name" | "address"
  readonly status: AnswerStatus
  /** The name of a name input, or an address's primary name when `names` has it. */
  readonly name: (IndexedNameDetail & { readonly isPrimary: boolean | null }) | null
  /** The names of an address input: the first page the indexer lists, 50 names by default on bigname. */
  readonly names: ReadonlyArray<IndexedNameDetail & { readonly isPrimary: boolean | null }>
  /**
   * Whether the address has more names than `names`. List them all with `Indexer.getNamesForAddress`. Unset when the
   * indexer does not say.
   */
  readonly hasMore?: boolean | undefined
  readonly reason: string | null
}

/**
 * A permission one address holds over a name, registry or resolver.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface PermissionRow {
  readonly address: Address
  readonly name: string | null
  readonly registrationId: string
  /** Powers in the indexer's vocabulary, such as `set_resolver` or `admin_renew`. */
  readonly powers: ReadonlyArray<string>
  /** Where the grant applies: `registry`, `registration`, `resolver`, … */
  readonly scope: string
  readonly relation: "operator" | "holder" | null
  /** The NameWrapper state the permission depends on. */
  readonly wrapperState: "wrapped" | "emancipated" | "locked" | null
  readonly lineage: { readonly [key: string]: unknown } | null
}

/**
 * An ENSv2 registry.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface IndexedRegistry {
  readonly chainId: number
  readonly address: Address
  /** The name whose children it holds, when known. */
  readonly name: string | null
  readonly parent: ContractRef | null
  readonly createdAt: bigint | null
  readonly createdBlockNumber: bigint | null
  readonly createdTransactionHash: Hex | null
  readonly counts: {
    readonly labels: number | null
    readonly roles: number | null
    readonly events: number | null
  } | null
  /** The names whose subregistry is this registry. */
  readonly referencedBy: ReadonlyArray<string>
}

/**
 * A label in an ENSv2 registry.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface RegistryLabel extends Subname {
  readonly roleHolderCount: number | null
}

/**
 * A resolver and the names bound to it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface IndexedResolver {
  readonly chainId: number
  readonly address: Address
  /** One page of the names using this resolver. */
  readonly names: ReadonlyArray<string>
  readonly cursor: string | null
  readonly hasMore: boolean
  /** The ENSv1 registry this resolver mirrors, for ENSv1 compatibility resolvers. */
  readonly mirrors: ContractRef | null
}

/**
 * A name linked to a record set of an ENSv2 resolver.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ResolverLink {
  /** The name; `""` when the indexer does not know its labels. */
  readonly name: string
  readonly node: Hex
  readonly recordId: string
  /** Whether it is the resolver's default record set. */
  readonly isDefault: boolean
  readonly blockNumber: bigint | null
  readonly transactionHash: Hex | null
}

/**
 * A role grant on an ENSv2 resolver.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ResolverRole {
  readonly address: Address
  readonly name: string | null
  readonly registrationId: string
  readonly powers: ReadonlyArray<string>
  readonly blockNumber: bigint | null
}

/**
 * A resolver on which an address holds roles.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface RoleHolderResolver extends ContractRef {
  readonly grantCount: number
  readonly powers: ReadonlyArray<string>
}

/**
 * What an indexer serves for one namespace.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface NamespaceInfo {
  readonly namespace: string
  /** How completely each feature (such as `subnames` or `verified_records`) is served. */
  readonly capabilities: { readonly [feature: string]: Completeness }
  readonly networks: ReadonlyArray<{
    readonly network: string
    readonly chainId: number | null
    /** The ENS protocol names resolve with on that network, and since which block. */
    readonly protocol: "ensV1" | "ensV2" | null
    readonly sinceBlock: bigint | null
  }>
}

/**
 * The indexing progress of one chain.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ChainStatus {
  readonly status: "ready" | "degraded" | "stale"
  readonly indexed: bigint | null
  readonly latest: bigint | null
  readonly safe: bigint | null
  readonly finalized: bigint | null
  readonly lagBlocks: number | null
  readonly lagSeconds: number | null
}

/**
 * An indexer's health.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface IndexerStatus {
  readonly status: "ready" | "degraded" | "stale"
  readonly chains: { readonly [chainId: number]: ChainStatus }
  /** The id of the indexer that answered. */
  readonly indexer: string
}
