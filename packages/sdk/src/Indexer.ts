/**
 * Indexer reads: names, subnames, an address's names, history, records, permissions, registries and resolvers, as an
 * indexer serves them, with the chain state each answer was read at.
 *
 * **Details**
 *
 * - The client reads through the indexer it was made with (`Ensforge.make({ indexer })`): `IndexerBigname.make()`,
 *   `IndexerGoldsky.make()`, `IndexerFallback.make([...])`, or your own with `Indexer.make` or `Indexer.fromPromise`.
 * - Every answer reports the indexer that gave it (`indexer`), its snapshot (`asOf`) and how complete it is.
 * - Indexers disagree on some fields and lag the chain. For the current on-chain state, read with `Name.get` and
 *   `Records.get`.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import type { Address } from "viem"

import type * as CoinType from "./CoinType.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as EnsforgeError from "./EnsforgeError.ts"
import type * as Event from "./Event.ts"
import type * as IndexerModel from "./IndexerModel.ts"
import * as adapters from "./internal/indexer/adapter.ts"
import * as internal from "./internal/indexer/indexer.ts"
import * as pagination from "./internal/indexer/paginate.ts"
import * as reads from "./internal/indexer/reads.ts"
import * as waiting from "./internal/indexer/waitForBlock.ts"
import { run } from "./internal/run.ts"

const TypeId = "~@ensforge/sdk/Indexer" as const

/**
 * An indexer the client reads through. Pass it to `Ensforge.make({ indexer })`.
 *
 * **Details**
 *
 * An immutable value. Make one with `IndexerBigname.make`, `IndexerGoldsky.make`, `IndexerFallback.make`,
 * `Indexer.make` or `Indexer.fromPromise`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Indexer extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: typeof TypeId
  /** The adapter's id, reported as `indexer` on its answers. A fallback's answers report the indexer that gave them. */
  readonly id: string
  /**
   * The adapter and where it reads from, such as `bigname:default`, or `bigname:<url>` with a custom `url`. Two
   * indexers with the same key answer alike, so caches can share their answers. It holds the whole `url`, with an API
   * key in it if it has one: pass keys in `headers`. Printing the indexer redacts it.
   */
  readonly key: string
}

/**
 * Types of `Indexer.Indexer`: its methods, their queries and answers, and the adapters `make` and `fromPromise` take.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace Indexer {
  /**
   * The query of each method, as adapters receive it.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Queries {
    readonly getName: Query.GetName
    readonly getNamesForAddress: Query.GetNamesForAddress
    readonly getSubnames: Query.GetSubnames
    readonly getHistory: Query.GetHistory
    readonly getEvents: Query.GetEvents
    readonly search: Query.Search
    readonly lookup: Query.Lookup
    readonly getNamesByExpiry: Query.GetNamesByExpiry
    readonly getPrimaryName: Query.GetPrimaryName
    readonly getRecords: Query.GetRecords
    readonly getPermissions: Query.GetPermissions
    readonly getRegistry: Query.GetRegistry
    readonly getRegistryLabels: Query.GetRegistryLabels
    readonly getResolver: Query.GetResolver
    readonly getResolverLinks: Query.GetResolverLinks
    readonly getResolverRoles: Query.GetResolverRoles
    readonly getResolvers: Query.GetResolvers
    readonly getNamespace: Query.GetNamespace
    readonly getStatus: Query.GetStatus
  }

  /**
   * The answer of each method. `null` means the indexer does not know the resource.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Answers {
    readonly getName: IndexerModel.Result<IndexerModel.IndexedNameDetail> | null
    readonly getNamesForAddress: IndexerModel.Page<IndexerModel.AddressName>
    readonly getSubnames: IndexerModel.Page<IndexerModel.Subname>
    readonly getHistory: IndexerModel.Page<IndexerModel.IndexedEvent>
    readonly getEvents: IndexerModel.Page<IndexerModel.IndexedEvent>
    readonly search: IndexerModel.Page<IndexerModel.IndexedName>
    readonly lookup: IndexerModel.Result<{ readonly results: ReadonlyArray<IndexerModel.LookupResult> }>
    readonly getNamesByExpiry: IndexerModel.Page<IndexerModel.ExpiringName>
    readonly getPrimaryName: IndexerModel.Result<IndexerModel.IndexedPrimaryName>
    readonly getRecords: IndexerModel.Result<IndexerModel.IndexedRecords> | null
    readonly getPermissions: IndexerModel.Page<IndexerModel.PermissionRow>
    readonly getRegistry: IndexerModel.Result<IndexerModel.IndexedRegistry> | null
    readonly getRegistryLabels: IndexerModel.Page<IndexerModel.RegistryLabel>
    readonly getResolver: IndexerModel.Result<IndexerModel.IndexedResolver> | null
    readonly getResolverLinks: IndexerModel.Page<IndexerModel.ResolverLink>
    readonly getResolverRoles: IndexerModel.Page<IndexerModel.ResolverRole>
    readonly getResolvers: IndexerModel.Page<IndexerModel.RoleHolderResolver>
    readonly getNamespace: IndexerModel.Result<IndexerModel.NamespaceInfo> | null
    readonly getStatus: IndexerModel.IndexerStatus
  }

  /**
   * The name of an indexer method.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Method = keyof Answers

  /**
   * What an adapter answers for an answer type: the answer with every `Meta` field optional. ensforge fills in the
   * missing ones (`completeness: "full"`, no snapshot) and sets `indexer` to the adapter's id.
   *
   * @stability stable
   * @category type-level
   * @since 1.3.0
   */
  export type Draft<A> = A extends null ? null : Omit<A, keyof IndexerModel.Meta> & Partial<IndexerModel.Meta>

  /**
   * What an adapter knows about the call besides its query.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Context {
    /** The client's chain, such as 1 for mainnet. */
    readonly chainId: number
  }

  /**
   * An adapter whose methods return Effects, for `Indexer.make`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Adapter =
    & {
      /** Reported as `indexer` on every answer. */
      readonly id: string
      /** What sets this indexer apart from others with the same id (see `Indexer.key`); the id when unset. */
      readonly key?: string | undefined
    }
    & {
      readonly [M in Method]?: (
        query: Queries[M],
        context: Context
      ) => Effect.Effect<Draft<Answers[M]>, EnsforgeError.EnsforgeError>
    }

  /**
   * An adapter whose methods return Promises, for `Indexer.fromPromise`. `signal` aborts when the read is cancelled.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type PromiseAdapter =
    & {
      /** Reported as `indexer` on every answer. */
      readonly id: string
      /** What sets this indexer apart from others with the same id (see `Indexer.key`); the id when unset. */
      readonly key?: string | undefined
    }
    & {
      readonly [M in Method]?: (
        query: Queries[M],
        context: Context & { readonly signal: AbortSignal }
      ) => Promise<Draft<Answers[M]>>
    }
}

/**
 * The queries adapters receive. The reads check and normalize their options first: names are normalized, addresses
 * checksummed and the namespace resolved.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace Query {
  /**
   * The snapshot a read of one resource reads at.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Snapshot {
    /** Read at a snapshot: an earlier answer's `asOfToken`, or a time (Unix seconds or a date). */
    readonly at?: { readonly token: string } | { readonly timestamp: bigint | Date } | undefined
    /**
     * How settled the data must be.
     *
     * @default "latest"
     */
    readonly finality?: "latest" | "safe" | "finalized" | undefined
  }

  /**
   * Paging, on list reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface List {
    /**
     * Rows per page, 1 to 200.
     *
     * @default 50
     */
    readonly limit?: number | undefined
    /** The previous page's `cursor`. */
    readonly cursor?: string | undefined
  }

  /**
   * The query of `getName`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface GetName extends Snapshot {
    readonly name: string
    readonly namespace: IndexerModel.Namespace
    /**
     * `verified` has the indexer read the answer on-chain.
     *
     * @default "indexed"
     */
    readonly source?: "indexed" | "verified" | undefined
  }

  /**
   * The query of `getNamesForAddress`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface GetNamesForAddress extends List {
    readonly address: Address
    /** Count every row (`totalCount`) up to 10,000, which is slower; up to 1,000 are counted without it. */
    readonly includeTotal?: boolean | undefined
    /** Every namespace the indexer serves when unset. */
    readonly namespace?: IndexerModel.Namespace | undefined
    /**
     * The relations to list. `any` is owner, manager and role holder; `resolvesTo` and `formerOwner` stand alone.
     *
     * @default "any"
     */
    readonly relation?: IndexerModel.Relation | "any" | ReadonlyArray<IndexerModel.Relation> | undefined
    /**
     * The coin type for `resolvesTo`, or `evm` for every EVM chain.
     *
     * @default 60n
     */
    readonly coinType?: bigint | "evm" | undefined
    /** Only direct children of this name. */
    readonly parent?: string | undefined
    readonly authority?: IndexerModel.Authority | ReadonlyArray<IndexerModel.Authority> | undefined
    /** Only names migrated to ENSv2, or only names not migrated. */
    readonly migrated?: boolean | undefined
    /** Expiry bounds (Unix seconds or dates), with `formerOwner` only. */
    readonly expiresAfter?: bigint | Date | undefined
    readonly expiresBefore?: bigint | Date | undefined
    readonly search?: string | undefined
    /**
     * Whether `search` matches from the start of a label (`prefix`) or anywhere (`contains`).
     *
     * @default "prefix"
     */
    readonly match?: "prefix" | "contains" | undefined
    readonly sort?: "name" | "expiry" | "registered" | "created" | undefined
    readonly order?: "asc" | "desc" | undefined
    /**
     * One row per name, or one per registration.
     *
     * @default "name"
     */
    readonly dedupe?: "name" | "registration" | undefined
  }

  /**
   * The query of `getSubnames`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface GetSubnames extends List {
    readonly name: string
    readonly namespace: IndexerModel.Namespace
    readonly search?: string | undefined
    /** Whether `search` matches from the start of a label (`prefix`) or anywhere (`contains`). */
    readonly match?: "prefix" | "contains" | undefined
    /**
     * How rows are ordered.
     *
     * @default "name"
     */
    readonly sort?: "name" | "expiry" | "registered" | undefined
    readonly order?: "asc" | "desc" | undefined
    /**
     * Include expired and released subnames.
     *
     * @default true
     */
    readonly includeExpired?: boolean | undefined
  }

  /**
   * The filters `getHistory` and `getEvents` share.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface HistoryFilters extends List {
    /** Only events of these types; an empty list is no filter. */
    readonly types?: ReadonlyArray<Event.Type> | undefined
    readonly excludeTypes?: ReadonlyArray<Event.Type> | undefined
    /** The indexer's raw event kinds (`IndexedEvent.kind`), such as `RecordChanged`; they narrow `types`. */
    readonly kinds?: ReadonlyArray<string> | undefined
    /** Count every row (`totalCount`), which is slower. */
    readonly includeTotal?: boolean | undefined
    /** A record key, such as `avatar`, `text:url` or `addr:60`. */
    readonly recordKey?: string | undefined
    /** Inclusive time bounds (Unix seconds or dates). */
    readonly from?: bigint | Date | undefined
    readonly to?: bigint | Date | undefined
    /**
     * The order, newest first by default.
     *
     * @default "desc"
     */
    readonly order?: "asc" | "desc" | undefined
    /**
     * Include each event's details (`data`, `action`).
     *
     * @default true
     */
    readonly includeData?: boolean | undefined
  }

  /**
   * The query of `getHistory`: a name's history, or an address's.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type GetHistory =
    & HistoryFilters
    & {
      /**
       * The name's events, its registrations' events, or both.
       *
       * @default "both"
       */
      readonly scope?: "name" | "registration" | "both" | undefined
    }
    & (
      | {
        readonly name: string
        readonly namespace: IndexerModel.Namespace
        readonly address?: undefined
        /** Also the registrations of its children. bigname refuses it for `eth` and `base.eth`. */
        readonly includeChildRegistrations?: boolean | undefined
        readonly relation?: undefined
      }
      | {
        readonly address: Address
        /** Every namespace the indexer serves when unset. */
        readonly namespace?: IndexerModel.Namespace | undefined
        readonly name?: undefined
        readonly includeChildRegistrations?: undefined
        /**
         * The relations whose names count.
         *
         * @default ["owner", "manager", "roleHolder"]
         */
        readonly relation?: ReadonlyArray<"owner" | "manager" | "roleHolder"> | undefined
      }
    )

  /**
   * The query of `getEvents`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface GetEvents extends HistoryFilters {
    /** Every namespace the indexer serves when unset. */
    readonly namespace?: IndexerModel.Namespace | undefined
    readonly name?: string | undefined
    readonly address?: Address | undefined
    readonly resolver?: IndexerModel.ContractRef | undefined
    /** The contract that emitted the events. */
    readonly contract?: Address | undefined
    readonly registrationId?: string | undefined
    readonly fromBlock?: bigint | undefined
    readonly toBlock?: bigint | undefined
  }

  /**
   * The query of `search`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Search extends List {
    readonly query: string
    /** Every namespace the indexer serves when unset. */
    readonly namespace?: IndexerModel.Namespace | undefined
    /**
     * Whether `query` matches from the start of a label (`prefix`) or anywhere (`contains`).
     *
     * @default "prefix"
     */
    readonly match?: "prefix" | "contains" | undefined
  }

  /**
   * The query of `lookup`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Lookup {
    /** Names and addresses, 1 to 1,000. */
    readonly inputs: ReadonlyArray<string>
    /** Every namespace the indexer serves when unset. */
    readonly namespace?: IndexerModel.Namespace | undefined
    /**
     * `feed` answers identity and expiry only, faster; `detail` adds the owner, the registration, the resolver and
     * the records.
     *
     * @default "detail"
     */
    readonly profile?: "feed" | "detail" | undefined
  }

  /**
   * A half-open window `[after, before)` of Unix seconds or dates.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Window {
    readonly after: bigint | Date
    readonly before: bigint | Date
  }

  /**
   * The query of `getNamesByExpiry`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface GetNamesByExpiry extends List {
    readonly namespace: IndexerModel.Namespace
    readonly expiresAfter?: bigint | Date | undefined
    readonly expiresBefore?: bigint | Date | undefined
    /** Up to 32 disjoint expiry windows; each row reports the `windowIndex` it matched. */
    readonly windows?: ReadonlyArray<Window> | undefined
    readonly graceEndsAfter?: bigint | Date | undefined
    readonly graceEndsBefore?: bigint | Date | undefined
    readonly graceWindows?: ReadonlyArray<Window> | undefined
    readonly authority?: IndexerModel.Authority | ReadonlyArray<IndexerModel.Authority> | undefined
    readonly parent?: string | undefined
    readonly sort?: "expiry" | "graceEnd" | undefined
    readonly order?: "asc" | "desc" | undefined
  }

  /**
   * The query of `getPrimaryName`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface GetPrimaryName {
    readonly address: Address
    /**
     * The coin type of the primary name.
     *
     * @default 60n
     */
    readonly coinType?: bigint | undefined
    /** Every namespace the indexer serves when unset. */
    readonly namespace?: IndexerModel.Namespace | undefined
    /** Both, the verified one first, when unset. */
    readonly source?: "indexed" | "verified" | undefined
  }

  /**
   * The query of `getRecords`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface GetRecords extends Snapshot {
    readonly name: string
    readonly namespace: IndexerModel.Namespace
    /** Record keys (`avatar`, `text:url`, `addr:60`, `contenthash`); the inventory's keys when unset. */
    readonly keys?: ReadonlyArray<string> | undefined
    /**
     * `false` answers only the inventory, without values.
     *
     * @default true
     */
    readonly values?: boolean | undefined
    /**
     * Read from the index, or have the indexer read the chain.
     *
     * @default "indexed"
     */
    readonly source?: "indexed" | "verified" | "auto" | undefined
    /** Read the records the name has on this resolver instead of its current one. */
    readonly resolver?: IndexerModel.ContractRef | undefined
  }

  /**
   * The query of `getPermissions`: the permissions over one name, registration, address or registry.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type GetPermissions =
    & List
    & {
      /** Every namespace the indexer serves when unset. */
      readonly namespace?: IndexerModel.Namespace | undefined
      /** Include how each grant was obtained. */
      readonly includeLineage?: boolean | undefined
    }
    & (
      | {
        readonly name: string
        readonly registrationId?: undefined
        readonly address?: undefined
        readonly registry?: undefined
      }
      | {
        readonly registrationId: string
        readonly name?: undefined
        readonly address?: undefined
        readonly registry?: undefined
      }
      | {
        readonly address: Address
        readonly name?: undefined
        readonly registrationId?: undefined
        readonly registry?: undefined
      }
      | {
        readonly registry: IndexerModel.ContractRef
        readonly name?: undefined
        readonly registrationId?: undefined
        readonly address?: undefined
      }
    )

  /**
   * The query of `getRegistry`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface GetRegistry extends Snapshot, IndexerModel.ContractRef {
    readonly includeCounts?: boolean | undefined
  }

  /**
   * The query of `getRegistryLabels`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface GetRegistryLabels extends List, IndexerModel.ContractRef {
    readonly owner?: Address | undefined
    readonly excludeOwner?: Address | undefined
  }

  /**
   * The query of `getResolver`, `getResolverLinks` and `getResolverRoles`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface GetResolver extends Snapshot, List, IndexerModel.ContractRef {}

  /**
   * The query of `getResolvers`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface GetResolvers extends List {
    readonly roleHolder: Address
    /** Only resolvers on this chain. */
    readonly chainId?: number | undefined
  }

  /**
   * The query of `getNamespace`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface GetNamespace {
    readonly namespace: IndexerModel.Namespace
  }

  /**
   * The query of `getStatus`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface GetStatus {}

  /**
   * The query of `getResolverLinks`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type GetResolverLinks = GetResolver

  /**
   * The query of `getResolverRoles`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type GetResolverRoles = GetResolver
}

/**
 * Checks whether a value is an indexer.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isIndexer: (u: unknown) => u is Indexer = internal.isIndexer

/**
 * Makes an indexer from Effect functions: an in-house API, a cache in front of another indexer, or a test indexer.
 *
 * **Details**
 *
 * - Implement only the methods you serve; the others fail with `IndexerError` (`IndexerUnsupported`), so
 *   `IndexerFallback` moves on to the next indexer.
 * - Queries arrive checked: names normalized, addresses checksummed, the namespace resolved.
 * - Answer `null` from reads of one resource (`getName`, `getRecords`, …) when it does not exist.
 * - Missing `Meta` fields get their defaults, and `indexer` is always the adapter's id. An answer that is not an
 *   object, or a page whose `items` is not an array, fails with `IndexerError` (`IndexerResponseInvalid`).
 * - Fail with an `IndexerError` to say how a failure counts, so `IndexerFallback` knows whether to move on.
 *
 * **Example** (An in-memory indexer)
 *
 * ```ts import.meta.vitest
 * import { Effect } from "effect"
 * import { Ensforge, Indexer } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const indexer = Indexer.make({
 *   id: "in-memory",
 *   getStatus: () => Effect.succeed({ status: "ready", chains: {} })
 * })
 * const ens = Ensforge.make({ chain: mainnet, indexer })
 *
 * const status = await Indexer.getStatus(ens)
 * status.indexer // => "in-memory"
 * ```
 *
 * @see fromPromise
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const make: (adapter: Indexer.Adapter) => Indexer = adapters.make

/**
 * Makes an indexer from Promise functions, as `Indexer.make` does from Effect functions.
 *
 * **Details**
 *
 * - Each method receives the query and `{ chainId, signal }`; `signal` aborts when the read is cancelled.
 * - A rejection with an ensforge error keeps it. Any other rejection fails with `IndexerError`
 *   (`IndexerUnavailable`), its `cause` the rejection, so `IndexerFallback` moves on.
 *
 * **Example** (An in-house API)
 *
 * ```ts
 * import { Indexer } from "@ensforge/sdk"
 *
 * const inHouse = Indexer.fromPromise({
 *   id: "in-house",
 *   getSubnames: async ({ name, cursor }, { signal }) => {
 *     const page = await api.subnames(name, cursor, { signal })
 *     return { items: page.items, cursor: page.next, hasMore: page.next !== null, totalCount: null }
 *   }
 * })
 * ```
 *
 * @see make
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromPromise: (adapter: Indexer.PromiseAdapter) => Indexer = adapters.fromPromise

/**
 * Iterates over every page of an indexer list, following `cursor` until the last page.
 *
 * **Details**
 *
 * Pages load one at a time, each after the previous one is consumed. `break` stops the requests.
 *
 * **Example** (Every subname of a name)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const pages = Indexer.paginate((options) => Indexer.getSubnames(ens, options), { name: "ens.eth", limit: 200 })
 * for await (const page of pages) {
 *   console.log(page.items.map((subname) => subname.name))
 * }
 * ```
 *
 * @stability stable
 * @category combinators
 * @since 1.3.0
 */
export const paginate: <O extends object, A>(
  load: (options: NoInfer<O> & { readonly cursor?: string | undefined }) => Promise<IndexerModel.Page<A>>,
  options: O & { readonly cursor?: string | undefined }
) => AsyncIterable<IndexerModel.Page<A>> = pagination.iterate

/**
 * Options every indexer read takes besides its parameters.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface SignalOption {
  /** Aborts the read: it rejects with `signal.reason` and stops its requests. */
  readonly signal?: AbortSignal | undefined
}

/**
 * A strict read fails instead of answering `null`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface StrictOption {
  /** Fail with `IndexerError` (`IndexerNotFound`) instead of answering `null` when the indexer does not know it. */
  readonly strict?: boolean | undefined
}

/**
 * A contract as reads take it: an address, on the client's chain unless `chainId` says otherwise.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ContractInput {
  readonly address: string
  /**
   * The chain the contract is on.
   *
   * @default the client's chain
   */
  readonly chainId?: number | undefined
}

/**
 * Types of `Indexer.getName`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getName {
  /**
   * What `Indexer.getName` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters extends Omit<Query.GetName, "namespace">, StrictOption {
    /**
     * The namespace of the name.
     *
     * @default "basenames" for `*.base.eth`, otherwise "ens"
     */
    readonly namespace?: IndexerModel.Namespace | undefined
  }
}

/**
 * Reads one name in full: owner, expiry, resolver, registry and the records the indexer has seen.
 *
 * **Details**
 *
 * - The namespace follows the name: `*.base.eth` is Basenames, everything else ENS.
 * - It answers `null` when the indexer does not know the name, and fails with `IndexerError` (`IndexerNotFound`)
 *   instead with `strict`.
 * - Names of Linea Names and Celonames fail with `IndexerError` (`IndexerUnsupported`): no indexer serves them.
 * - Fails with `InputError` (`InvalidName`) for an invalid name or the root.
 *
 * **Example** (Reading a name)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const name = await Indexer.getName(ens, { name: "nick.eth" })
 * console.log(name?.owner, name?.expiresAt, name?.asOf?.blockNumber)
 * ```
 *
 * @see Name.get for the name's state read on-chain
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function getName(
  ens: Ensforge.Ensforge,
  options: getName.Parameters & SignalOption & { readonly strict: true }
): Promise<IndexerModel.Result<IndexerModel.IndexedNameDetail>>
export function getName(
  ens: Ensforge.Ensforge,
  options: getName.Parameters & SignalOption
): Promise<IndexerModel.Result<IndexerModel.IndexedNameDetail> | null>
export function getName(
  ens: Ensforge.Ensforge,
  options: getName.Parameters & SignalOption
): Promise<IndexerModel.Result<IndexerModel.IndexedNameDetail> | null> {
  return run(reads.getName(ens, options), options)
}

/**
 * Types of `Indexer.getNamesForAddress`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getNamesForAddress {
  /**
   * What `Indexer.getNamesForAddress` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters extends Omit<Query.GetNamesForAddress, "address" | "coinType" | "parent"> {
    readonly address: string
    /**
     * The coin for `resolvesTo`, or `evm` for every EVM chain.
     *
     * @default "eth"
     */
    readonly coin?: CoinType.Input | "evm" | undefined
    /** Only direct children of this name. */
    readonly parent?: string | undefined
  }
}

/**
 * Lists the names an address owns, manages, holds roles on, resolves to or used to own.
 *
 * **Details**
 *
 * Fails with `InputError` (`InvalidAddress`, `InvalidCoinType`, `InvalidName`) for invalid input.
 *
 * **Example** (Names an address owns)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const page = await Indexer.getNamesForAddress(ens, { address: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5", relation: "owner" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getNamesForAddress = (
  ens: Ensforge.Ensforge,
  options: getNamesForAddress.Parameters & SignalOption
): Promise<IndexerModel.Page<IndexerModel.AddressName>> => run(reads.getNamesForAddress(ens, options), options)

/**
 * Types of `Indexer.getSubnames`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getSubnames {
  /**
   * What `Indexer.getSubnames` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters extends Omit<Query.GetSubnames, "namespace"> {
    /**
     * The namespace of the name.
     *
     * @default "basenames" for `base.eth` and its subnames, otherwise "ens"
     */
    readonly namespace?: IndexerModel.Namespace | undefined
  }
}

/**
 * Lists the direct children of a name.
 *
 * **Details**
 *
 * - Fails with `IndexerError` (`IndexerNotFound`) when the indexer does not know the name.
 * - Rows can move or repeat between pages when subnames change while you page.
 * - Fails with `InputError` (`InvalidName`) for an invalid name or the root.
 *
 * **Example** (The first page of subnames)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const page = await Indexer.getSubnames(ens, { name: "ens.eth", limit: 100 })
 * ```
 *
 * @see paginate
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getSubnames = (
  ens: Ensforge.Ensforge,
  options: getSubnames.Parameters & SignalOption
): Promise<IndexerModel.Page<IndexerModel.Subname>> => run(reads.getSubnames(ens, options), options)

/**
 * Types of `Indexer.getHistory`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getHistory {
  /**
   * What `Indexer.getHistory` reads: a name's history, or an address's.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters =
    & Query.HistoryFilters
    & {
      readonly namespace?: IndexerModel.Namespace | undefined
      /**
       * The name's events, its registrations' events, or both.
       *
       * @default "both"
       */
      readonly scope?: "name" | "registration" | "both" | undefined
    }
    & (
      | {
        readonly name: string
        readonly address?: undefined
        /** Also the registrations of its children. bigname refuses it for `eth` and `base.eth`. */
        readonly includeChildRegistrations?: boolean | undefined
        readonly relation?: undefined
      }
      | {
        readonly address: string
        readonly name?: undefined
        readonly includeChildRegistrations?: undefined
        /**
         * The relations whose names count.
         *
         * @default ["owner", "manager", "roleHolder"]
         */
        readonly relation?: ReadonlyArray<"owner" | "manager" | "roleHolder"> | undefined
      }
    )
}

/**
 * Lists the events of a name, or of the names an address relates to, newest first.
 *
 * **Details**
 *
 * Fails with `IndexerError` (`IndexerNotFound`) when the indexer does not know the name, and with `InputError`
 * (`InvalidName`, `InvalidAddress`) for invalid input.
 *
 * **Example** (A name's record changes)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const page = await Indexer.getHistory(ens, { name: "nick.eth", types: ["record"] })
 * ```
 *
 * @see Event.get for history read from the chain
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getHistory = (
  ens: Ensforge.Ensforge,
  options: getHistory.Parameters & SignalOption
): Promise<IndexerModel.Page<IndexerModel.IndexedEvent>> => run(reads.getHistory(ens, options), options)

/**
 * Types of `Indexer.getEvents`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getEvents {
  /**
   * What `Indexer.getEvents` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters extends Omit<Query.GetEvents, "name" | "address" | "resolver" | "contract"> {
    readonly name?: string | undefined
    readonly address?: string | undefined
    readonly resolver?: ContractInput | undefined
    /** The contract that emitted the events. */
    readonly contract?: string | undefined
  }
}

/**
 * Lists events across names, filtered by name, address, resolver, contract, registration or block range.
 *
 * **Details**
 *
 * Fails with `InputError` (`InvalidName`, `InvalidAddress`) for invalid input.
 *
 * **Example** (Registrations in a block range)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const page = await Indexer.getEvents(ens, { types: ["registration"], fromBlock: 21000000n, toBlock: 21001000n })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getEvents = (
  ens: Ensforge.Ensforge,
  options: getEvents.Parameters & SignalOption
): Promise<IndexerModel.Page<IndexerModel.IndexedEvent>> => run(reads.getEvents(ens, options), options)

/**
 * Searches names by label.
 *
 * **Details**
 *
 * The query is trimmed and lowercased. A blank query fails with `InputError` (`InvalidArgument`).
 *
 * **Example** (Names starting with a label)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const page = await Indexer.search(ens, { query: "nick" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const search = (
  ens: Ensforge.Ensforge,
  options: Query.Search & SignalOption
): Promise<IndexerModel.Page<IndexerModel.IndexedName>> => run(reads.search(ens, options), options)

/**
 * Looks up to 1,000 names and addresses in one request: each name's details, each address's names.
 *
 * **Details**
 *
 * - Each input has its own `status`.
 * - An address lists the first page of its names. `hasMore` says when it has others, which
 *   `Indexer.getNamesForAddress` lists; `Indexer.getPrimaryName` finds its primary name wherever it is.
 * - Fails with `InputError` (`InvalidArgument`) for no inputs or more than 1,000.
 *
 * **Example** (A feed of names and addresses)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const { results } = await Indexer.lookup(ens, { inputs: ["nick.eth", "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5"] })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const lookup = (
  ens: Ensforge.Ensforge,
  options: Query.Lookup & SignalOption
): Promise<IndexerModel.Result<{ readonly results: ReadonlyArray<IndexerModel.LookupResult> }>> =>
  run(reads.lookup(ens, options), options)

/**
 * Types of `Indexer.getNamesByExpiry`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getNamesByExpiry {
  /**
   * What `Indexer.getNamesByExpiry` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters extends Omit<Query.GetNamesByExpiry, "namespace"> {
    /**
     * The namespace to read.
     *
     * @default "ens"
     */
    readonly namespace?: IndexerModel.Namespace | undefined
  }
}

/**
 * Lists names by when they expire or leave their grace period, in windows or between bounds.
 *
 * **Details**
 *
 * Fails with `InputError` (`InvalidName`) for an invalid `parent`.
 *
 * **Example** (Names expiring this week)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const now = new Date()
 * const page = await Indexer.getNamesByExpiry(ens, {
 *   expiresAfter: now,
 *   expiresBefore: new Date(now.getTime() + 7 * 86_400_000)
 * })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getNamesByExpiry = (
  ens: Ensforge.Ensforge,
  options: getNamesByExpiry.Parameters & SignalOption
): Promise<IndexerModel.Page<IndexerModel.ExpiringName>> => run(reads.getNamesByExpiry(ens, options), options)

/**
 * Types of `Indexer.getPrimaryName`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getPrimaryName {
  /**
   * What `Indexer.getPrimaryName` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters extends Omit<Query.GetPrimaryName, "address" | "coinType"> {
    readonly address: string
    /**
     * The coin of the primary name.
     *
     * @default "eth"
     */
    readonly coin?: CoinType.Input | undefined
  }
}

/**
 * Reads an address's primary name as the indexer knows it, and as it verified it on-chain.
 *
 * **Details**
 *
 * `name` is the verified answer when there is one, the indexed one otherwise; `answers` has both. Fails with
 * `InputError` (`InvalidAddress`, `InvalidCoinType`) for invalid input.
 *
 * **Example** (An address's primary name)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const primary = await Indexer.getPrimaryName(ens, { address: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5" })
 * ```
 *
 * @see PrimaryName.get for the primary name read and verified on-chain
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getPrimaryName = (
  ens: Ensforge.Ensforge,
  options: getPrimaryName.Parameters & SignalOption
): Promise<IndexerModel.Result<IndexerModel.IndexedPrimaryName>> => run(reads.getPrimaryName(ens, options), options)

/**
 * Types of `Indexer.getRecords`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getRecords {
  /**
   * What `Indexer.getRecords` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters extends Omit<Query.GetRecords, "namespace" | "resolver">, StrictOption {
    /**
     * The namespace of the name.
     *
     * @default "basenames" for `*.base.eth`, otherwise "ens"
     */
    readonly namespace?: IndexerModel.Namespace | undefined
    /** Read the records the name has on this resolver instead of its current one. */
    readonly resolver?: ContractInput | undefined
  }
}

/**
 * Reads a name's records and the inventory of record keys its resolver has seen.
 *
 * **Details**
 *
 * - Bare keys are text records: `avatar` reads `text:avatar`.
 * - It answers `null` when the indexer does not know the name, and fails with `IndexerError` (`IndexerNotFound`)
 *   instead with `strict`.
 * - Fails with `InputError` (`InvalidName`, `InvalidAddress`) for invalid input.
 *
 * **Example** (Two text records)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const records = await Indexer.getRecords(ens, { name: "nick.eth", keys: ["avatar", "url"] })
 * ```
 *
 * @see Records.get for records read on-chain
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function getRecords(
  ens: Ensforge.Ensforge,
  options: getRecords.Parameters & SignalOption & { readonly strict: true }
): Promise<IndexerModel.Result<IndexerModel.IndexedRecords>>
export function getRecords(
  ens: Ensforge.Ensforge,
  options: getRecords.Parameters & SignalOption
): Promise<IndexerModel.Result<IndexerModel.IndexedRecords> | null>
export function getRecords(
  ens: Ensforge.Ensforge,
  options: getRecords.Parameters & SignalOption
): Promise<IndexerModel.Result<IndexerModel.IndexedRecords> | null> {
  return run(reads.getRecords(ens, options), options)
}

/**
 * Types of `Indexer.getPermissions`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getPermissions {
  /**
   * What `Indexer.getPermissions` reads: the permissions over one name, registration, address or registry.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters =
    & Query.List
    & {
      readonly namespace?: IndexerModel.Namespace | undefined
      /** Include how each grant was obtained. */
      readonly includeLineage?: boolean | undefined
    }
    & (
      | {
        readonly name: string
        readonly registrationId?: undefined
        readonly address?: undefined
        readonly registry?: undefined
      }
      | {
        readonly registrationId: string
        readonly name?: undefined
        readonly address?: undefined
        readonly registry?: undefined
      }
      | {
        readonly address: string
        readonly name?: undefined
        readonly registrationId?: undefined
        readonly registry?: undefined
      }
      | {
        readonly registry: ContractInput
        readonly name?: undefined
        readonly registrationId?: undefined
        readonly address?: undefined
      }
    )
}

/**
 * Lists who holds which powers over a name, a registration, an address's grants or a registry.
 *
 * **Details**
 *
 * Fails with `InputError` (`InvalidArgument`) unless exactly one of `name`, `registrationId`, `address` and `registry`
 * is set, and with `InputError` (`InvalidName`, `InvalidAddress`) for invalid input.
 *
 * **Example** (The permissions over a name)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const page = await Indexer.getPermissions(ens, { name: "nick.eth" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getPermissions = (
  ens: Ensforge.Ensforge,
  options: getPermissions.Parameters & SignalOption
): Promise<IndexerModel.Page<IndexerModel.PermissionRow>> => run(reads.getPermissions(ens, options), options)

/**
 * Types of `Indexer.getRegistry`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getRegistry {
  /**
   * What `Indexer.getRegistry` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters extends Query.Snapshot, ContractInput, StrictOption {
    /** Count its labels, roles and events. */
    readonly includeCounts?: boolean | undefined
  }
}

/**
 * Reads an ENSv2 registry: the name whose children it holds, its parent registry and the names pointing at it.
 *
 * **Details**
 *
 * It answers `null` when the indexer does not know the registry, and fails with `IndexerError` (`IndexerNotFound`)
 * instead with `strict`. Fails with `InputError` (`InvalidAddress`) for an invalid address.
 *
 * **Example** (A registry with its counts)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const registry = await Indexer.getRegistry(ens, { address: registryAddress, includeCounts: true })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function getRegistry(
  ens: Ensforge.Ensforge,
  options: getRegistry.Parameters & SignalOption & { readonly strict: true }
): Promise<IndexerModel.Result<IndexerModel.IndexedRegistry>>
export function getRegistry(
  ens: Ensforge.Ensforge,
  options: getRegistry.Parameters & SignalOption
): Promise<IndexerModel.Result<IndexerModel.IndexedRegistry> | null>
export function getRegistry(
  ens: Ensforge.Ensforge,
  options: getRegistry.Parameters & SignalOption
): Promise<IndexerModel.Result<IndexerModel.IndexedRegistry> | null> {
  return run(reads.getRegistry(ens, options), options)
}

/**
 * Types of `Indexer.getRegistryLabels`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getRegistryLabels {
  /**
   * What `Indexer.getRegistryLabels` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters extends Query.List, ContractInput {
    /** Only labels this address holds. */
    readonly owner?: string | undefined
    /** Only labels this address does not hold. */
    readonly excludeOwner?: string | undefined
  }
}

/**
 * Lists the labels of an ENSv2 registry.
 *
 * **Details**
 *
 * Fails with `IndexerError` (`IndexerNotFound`) when the indexer does not know the registry, and with `InputError`
 * (`InvalidAddress`) for an invalid address.
 *
 * **Example** (The labels of a registry)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const page = await Indexer.getRegistryLabels(ens, { address: registryAddress })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getRegistryLabels = (
  ens: Ensforge.Ensforge,
  options: getRegistryLabels.Parameters & SignalOption
): Promise<IndexerModel.Page<IndexerModel.RegistryLabel>> => run(reads.getRegistryLabels(ens, options), options)

/**
 * Types of `Indexer.getResolver`, `Indexer.getResolverLinks` and `Indexer.getResolverRoles`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getResolver {
  /**
   * What `Indexer.getResolver`, `Indexer.getResolverLinks` and `Indexer.getResolverRoles` read.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters extends Query.Snapshot, Query.List, ContractInput {}
}

/**
 * Reads a resolver: one page of the names bound to it, and the ENSv1 registry it mirrors.
 *
 * **Details**
 *
 * It answers `null` when the indexer does not know the resolver, and fails with `IndexerError` (`IndexerNotFound`)
 * instead with `strict`. Fails with `InputError` (`InvalidAddress`) for an invalid address.
 *
 * **Example** (The names on a resolver)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const resolver = await Indexer.getResolver(ens, { address: resolverAddress })
 * ```
 *
 * @see Resolver.get for the resolver read on-chain
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function getResolver(
  ens: Ensforge.Ensforge,
  options: getResolver.Parameters & StrictOption & SignalOption & { readonly strict: true }
): Promise<IndexerModel.Result<IndexerModel.IndexedResolver>>
export function getResolver(
  ens: Ensforge.Ensforge,
  options: getResolver.Parameters & StrictOption & SignalOption
): Promise<IndexerModel.Result<IndexerModel.IndexedResolver> | null>
export function getResolver(
  ens: Ensforge.Ensforge,
  options: getResolver.Parameters & StrictOption & SignalOption
): Promise<IndexerModel.Result<IndexerModel.IndexedResolver> | null> {
  return run(reads.getResolver(ens, options), options)
}

/**
 * Lists the names linked to record sets of an ENSv2 resolver.
 *
 * **Details**
 *
 * Fails with `InputError` (`InvalidAddress`) for an invalid address.
 *
 * **Example** (A resolver's links)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const page = await Indexer.getResolverLinks(ens, { address: resolverAddress })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getResolverLinks = (
  ens: Ensforge.Ensforge,
  options: getResolver.Parameters & SignalOption
): Promise<IndexerModel.Page<IndexerModel.ResolverLink>> => run(reads.getResolverLinks(ens, options), options)

/**
 * Lists the role grants on an ENSv2 resolver.
 *
 * **Details**
 *
 * Fails with `InputError` (`InvalidAddress`) for an invalid address.
 *
 * **Example** (A resolver's roles)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const page = await Indexer.getResolverRoles(ens, { address: resolverAddress })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getResolverRoles = (
  ens: Ensforge.Ensforge,
  options: getResolver.Parameters & SignalOption
): Promise<IndexerModel.Page<IndexerModel.ResolverRole>> => run(reads.getResolverRoles(ens, options), options)

/**
 * Types of `Indexer.getResolvers`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getResolvers {
  /**
   * What `Indexer.getResolvers` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters extends Omit<Query.GetResolvers, "roleHolder"> {
    readonly roleHolder: string
  }
}

/**
 * Lists the resolvers on which an address holds roles.
 *
 * **Details**
 *
 * Goldsky does not serve it, nor bigname before v0.14: both fail with `IndexerError` (`IndexerUnsupported`). Fails
 * with `InputError` (`InvalidAddress`) for an invalid address.
 *
 * **Example** (An address's resolvers)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const page = await Indexer.getResolvers(ens, { roleHolder: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getResolvers = (
  ens: Ensforge.Ensforge,
  options: getResolvers.Parameters & SignalOption
): Promise<IndexerModel.Page<IndexerModel.RoleHolderResolver>> => run(reads.getResolvers(ens, options), options)

/**
 * Types of `Indexer.getNamespace`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getNamespace {
  /**
   * What `Indexer.getNamespace` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters extends StrictOption {
    /**
     * The namespace to read.
     *
     * @default "ens"
     */
    readonly namespace?: IndexerModel.Namespace | undefined
  }
}

/**
 * Reads what the indexer serves for a namespace: each feature's completeness, and the networks it reads.
 *
 * **Details**
 *
 * It answers `null` when the indexer does not know the namespace, and fails with `IndexerError` (`IndexerNotFound`)
 * instead with `strict`.
 *
 * **Example** (What the indexer serves for Basenames)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const info = await Indexer.getNamespace(ens, { namespace: "basenames" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function getNamespace(
  ens: Ensforge.Ensforge,
  options: getNamespace.Parameters & SignalOption & { readonly strict: true }
): Promise<IndexerModel.Result<IndexerModel.NamespaceInfo>>
export function getNamespace(
  ens: Ensforge.Ensforge,
  options?: getNamespace.Parameters & SignalOption
): Promise<IndexerModel.Result<IndexerModel.NamespaceInfo> | null>
export function getNamespace(
  ens: Ensforge.Ensforge,
  options: getNamespace.Parameters & SignalOption = {}
): Promise<IndexerModel.Result<IndexerModel.NamespaceInfo> | null> {
  return run(reads.getNamespace(ens, options), options)
}

/**
 * Reads the indexer's health: how far each chain is indexed, and how far behind the chain it is.
 *
 * **Example** (How far behind the indexer is)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() })
 * const status = await Indexer.getStatus(ens)
 * console.log(status.chains[1]?.lagBlocks)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getStatus = (ens: Ensforge.Ensforge, options?: SignalOption): Promise<IndexerModel.IndexerStatus> =>
  run(reads.getStatus(ens), options)

/**
 * Types of `Indexer.waitForBlock`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace waitForBlock {
  /**
   * What `Indexer.waitForBlock` waits for.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters {
    /** The block the indexer must have indexed, such as a write receipt's `blockNumber`. */
    readonly blockNumber: bigint
    /**
     * The chain of the block: an L2 for a name that lives there.
     *
     * @default the client's chain
     */
    readonly chainId?: number | undefined
    /**
     * How long to wait, in milliseconds.
     *
     * @default 60000
     */
    readonly timeout?: number | undefined
  }
}

/**
 * Waits until the indexer has indexed a block, so indexer reads after a write show it. Resolves with the chain's
 * status once `indexed` reaches `blockNumber`.
 *
 * **Details**
 *
 * - It polls `Indexer.getStatus` every 2 seconds. A lagging indexer and one failing for now (`isRetryable`) are asked
 *   again; any other failure rejects at once.
 * - It fails with `IndexerError` (`IndexerBehind`) when `timeout` passes first, and with `IndexerError`
 *   (`IndexerUnsupported`) when the indexer's status does not report the chain or the indexer serves no status.
 * - Chain reads need no wait: `Write.send` resolves after the receipts.
 *
 * **Example** (Reading a new subname from the indexer)
 *
 * ```ts
 * import { Ensforge, Indexer, IndexerBigname, Subname, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient, indexer: IndexerBigname.make() })
 * const { receipts } = await Write.send(ens, Subname.create({ name: "pay.alice.eth", owner: "0xB0b…" }))
 *
 * await Indexer.waitForBlock(ens, { blockNumber: receipts.at(-1)!.blockNumber })
 * const subnames = await Indexer.getSubnames(ens, { name: "alice.eth" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const waitForBlock = (
  ens: Ensforge.Ensforge,
  options: waitForBlock.Parameters & SignalOption
): Promise<IndexerModel.ChainStatus> => run(waiting.waitForBlock(ens, options), options)
