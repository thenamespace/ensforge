/**
 * ENSv1 to ENSv2 migration: whether a name can migrate and what it becomes, and the write that migrates it with its
 * resolver, records and subnames.
 *
 * @stability stable
 * @since 1.3.0
 */
import type { Address } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as InputError from "./InputError.ts"
import * as reads from "./internal/migration/get.ts"
import { run } from "./internal/run.ts"
import * as writes from "./internal/write/write.ts"
import type * as MigrationError from "./MigrationError.ts"
import type * as NameError from "./NameError.ts"
import type * as Records from "./Records.ts"
import type * as Registration from "./Registration.ts"
import type * as RegistrationError from "./RegistrationError.ts"
import type * as ResolverError from "./ResolverError.ts"
import type * as Role from "./Role.ts"
import type * as WalletError from "./WalletError.ts"
import type * as Wrapper from "./Wrapper.ts"
import type * as Write from "./Write.ts"

/**
 * How an ENSv1 name moves to ENSv2.
 *
 * **Details**
 *
 * - `unwrapped`: a `.eth` second-level name on the BaseRegistrar.
 * - `wrapped-unlocked`: a wrapped `.eth` name without `cannotUnwrap`.
 * - `wrapped-locked`: a wrapped `.eth` name with `cannotUnwrap`. ENSv2 gives it a WrapperRegistry whose roles follow
 *   its fuses.
 * - `locked-child`: a locked or emancipated wrapped subname, moved into its parent's WrapperRegistry once the parent
 *   has migrated.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Route = "unwrapped" | "wrapped-unlocked" | "wrapped-locked" | "locked-child"

/**
 * Why a name cannot migrate now.
 *
 * **Details**
 *
 * - `not-eth`: not a `.eth` name or one of its subnames.
 * - `expired`: the ENSv1 registration expired. In grace, renew first or pass `renew`.
 * - `not-reserved`: ENSv2 holds no reservation for the name.
 * - `not-owner`: the account neither holds the name's token nor is an approved operator.
 * - `cannot-transfer`: the `cannotTransfer` fuse is burned.
 * - `frozen-approval`: `cannotApprove` is burned while a token approval is set.
 * - `parent-not-migrated`: a locked child whose parent is still on ENSv1.
 * - `unlocked-child`: a subname without its own token route. It is recreated through its parent (`subnames`).
 * - `locked-resolver`: `cannotSetResolver` keeps a resolver that could no longer be edited.
 * - `unknown-label`: only the label's hash is known.
 * - `uncertified-parent-registry`: a locked child's parent registry is not the WrapperRegistry the parent's migration
 *   created. The child's transfer into it could not be undone.
 * - `wrapper-out-of-sync`: the name was renewed without the NameWrapper being told, which no longer transfers it once
 *   its old NameWrapper expiry, less the grace period, passes. Run `Wrapper.sync` first:
 *   any account may send it, and it charges no rent. A renewal through `Registration.renew` syncs the name too.
 * - `records-not-replayable`: a locked `cannotSetResolver` name with records goes to another owner, who alone can
 *   write them on its new PublicResolverV2.
 * - `recipient-cannot-receive`: the new owner is a contract, or an EIP-7702 account, that does not accept ERC-1155
 *   tokens, so the transfer would revert.
 * - `resolver-conflict`, `registry-conflict`: an earlier, interrupted migration deployed the name's resolver or a
 *   subname's registry for another owner. Its address cannot be deployed again.
 * - `subnames-left-behind`: some of the name's subnames cannot be recreated on ENSv2. The error's detail lists each
 *   with its reason. Pass `allowLeavingSubnames` to migrate without them.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Blocker =
  | "not-eth"
  | "expired"
  | "not-reserved"
  | "not-owner"
  | "cannot-transfer"
  | "frozen-approval"
  | "parent-not-migrated"
  | "unlocked-child"
  | "locked-resolver"
  | "unknown-label"
  | "uncertified-parent-registry"
  | "wrapper-out-of-sync"
  | "records-not-replayable"
  | "recipient-cannot-receive"
  | "resolver-conflict"
  | "registry-conflict"
  | "subnames-left-behind"

/**
 * Where a name's records end up.
 *
 * **Details**
 *
 * - `new`: a PermissionedResolver created for the name, with its records copied in.
 * - `owned`: the account's shared PermissionedResolver, records copied. From an EOA it is the signer's resolver; the
 *   ENS app's is reached only through an HCA.
 * - `keep`: the current resolver. Records on an ENSv1 public resolver become read-only.
 * - `address`: a resolver the caller names.
 * - `public-v2`: a locked name's public resolver, which ENSv2 swaps for PublicResolverV2.
 * - `none`: no resolver.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ResolverPlan = "new" | "owned" | "keep" | "address" | "public-v2" | "none"

/**
 * The resolver a migration gives the name: a new PermissionedResolver (`"new"`), the account's own (`"owned"`), the
 * current one (`"keep"`), or one at an address.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ResolverChoice = "new" | "owned" | "keep" | Address

/**
 * Migration state of one name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Status {
  /** The normalized name. */
  readonly name: string
  readonly status: "eligible" | "blocked" | "migrated" | "not-required"
  readonly route: Route | null
  readonly blockers: ReadonlyArray<Blocker>
  /** Holder of the token that moves: the registrant, or the NameWrapper owner. */
  readonly owner: Address | null
  /** ENSv1 registry owner of an unwrapped `.eth` name, when it differs from the registrant. */
  readonly manager: Address | null
  /** NameWrapper fuses of a wrapped name, by name as `Wrapper.decodeFuses` gives them. */
  readonly fuses: ReadonlyArray<Wrapper.Fuse> | null
  /** ENSv1 expiry. */
  readonly expiry: bigint | null
  /** Expiry of the ENSv2 reservation the migration claims. */
  readonly reservationExpiry: bigint | null
  readonly resolver: {
    /** The current ENSv1 resolver. */
    readonly current: Address | null
    /** What the migration does with it. */
    readonly plan: ResolverPlan
  }
  /** ENSv2 state after migrating. */
  readonly after: {
    /** The registry the name lands in. */
    readonly registry: Address | null
    /** `wrapper-registry` for locked names, whose subnames the wrapper registry holds; else `null`. */
    readonly subregistry: "wrapper-registry" | null
    readonly expiry: bigint | null
    /** Roles the owner gets on the name. */
    readonly roles: ReadonlyArray<Role.RegistryName>
  }
}

/**
 * What the client's indexer found to carry over when a name migrates.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Discovery {
  /** Record keys copied to the new resolver, and keys that stay behind (public keys, DNS records). */
  readonly records: {
    readonly keys: ReadonlyArray<string>
    readonly skipped: ReadonlyArray<string>
    /** `false` when the indexer could not list every key. */
    readonly complete: boolean
  } | null
  /**
   * Live subnames at every depth that `migrate` recreates by default, including those with unknown labels it cannot
   * recreate.
   */
  readonly subnames: ReadonlyArray<string> | null
}

/**
 * One name to migrate, with what to carry over.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type NameInput = string | {
  readonly name: string
  /**
   * Records to write on the name's new resolver: its full profile. Without them the indexer's record inventory is
   * copied, with values read on chain. Without an indexer, a name with a resolver whose records are copied fails with
   * `MigrationError` (`RecordsUnknown`), or copies the common keys with `allowIncompleteRecords`.
   */
  readonly records?: Records.Changes | undefined
  /**
   * Subnames to recreate, at any depth: full names, or names relative to this one (`"pay"`, `"b.a"`). Every level
   * between the name and a listed subname is recreated too. Without this list the indexer's live subnames are
   * recreated; `[]` recreates none.
   */
  readonly subnames?: ReadonlyArray<string> | undefined
  /** Gives this unwrapped name's ENSv1 manager its record roles on the new resolver; overrides `preserveManager`. */
  readonly preserveManager?: boolean | undefined
}

/**
 * A name a migration leaves on ENSv1, and why.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface LeftBehind {
  readonly name: string
  readonly reason: string
}

/**
 * What a migration returns once sent.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Output {
  /** Each migrated name with its ENSv2 owner, registry and resolver. */
  readonly names: ReadonlyArray<{
    readonly name: string
    readonly owner: Address
    readonly registry: Address
    readonly resolver: Address | null
  }>
  readonly leftBehind: ReadonlyArray<LeftBehind>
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
 * Types of `Migration.get`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace get {
  /**
   * What `Migration.get` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & {
    readonly name: string
    /** The account that would migrate the name. The client's account by default. */
    readonly account?: Address | undefined
    /** The resolver the migration would give the name. */
    readonly resolver?: ResolverChoice | undefined
  }

  /**
   * What `Migration.get` returns.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Value = Status & { readonly discovered: Discovery | null }
}

/**
 * Reads whether a name can migrate from ENSv1 to ENSv2, and what it becomes there.
 *
 * **Details**
 *
 * - `status` is `eligible`, `blocked` (with `blockers`), `migrated` or `not-required` (the name is not on ENSv1).
 * - `route` says how the name moves; `after` gives its ENSv2 registry, expiry and the owner's roles.
 * - `account` is checked as the account that would migrate the name: the client's by default.
 * - `resolver.plan` says what the migration does with the resolver for the `resolver` choice.
 * - With an indexer, `discovered` lists the record keys and the subnames a migration carries over. It is `null`
 *   without one. The indexer answers for its latest block, whatever block the rest is read at.
 * - Fails with `ConfigError` (`UnsupportedOnDeployment`) on a deployment without ENSv2 migration.
 *
 * **Example** (Checking a name's migration status)
 *
 * ```ts
 * import { Ensforge, Migration } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const status = await Migration.get(ens, { name: "nick.eth" })
 * console.log(status.status, status.blockers, status.route)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = (ens: Ensforge.Ensforge, options: get.Parameters & SignalOption): Promise<get.Value> =>
  run(reads.get(ens, options), options)

/**
 * Types of `Migration.migrate`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace migrate {
  /**
   * What `Migration.migrate` migrates.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly names: NameInput | ReadonlyArray<NameInput>
    /**
     * The resolver each name gets. By default a name on a public resolver gets `"new"`, a name on any other resolver
     * keeps it, and a name without one gets none. A locked `cannotSetResolver` name keeps its resolver, or moves from a
     * public one to PublicResolverV2.
     */
    readonly resolver?: ResolverChoice | undefined
    /**
     * The ENSv2 owner of every name. By default each name's current holder, or the signer for a name in grace,
     * whose holder the registrar does not report. The default is never a route's account.
     */
    readonly owner?: Address | undefined
    /** Copies the records that can be read when some cannot, instead of failing with `RecordsUnknown`. */
    readonly allowIncompleteRecords?: boolean | undefined
    /** Moves a locked `cannotSetResolver` name with records to another owner, leaving its records behind. */
    readonly allowEmptyResolver?: boolean | undefined
    /** Migrates a name whose subnames cannot all be recreated, leaving them on ENSv1. */
    readonly allowLeavingSubnames?: boolean | undefined
    /** Gives each unwrapped name's ENSv1 manager its record roles on the new resolver. */
    readonly preserveManager?: boolean | undefined
    /** Adds each locked child's ENSv1 parents that have not migrated, parent first. */
    readonly migrateParents?: boolean | undefined
    /** Finishes what an interrupted migration left: names on ENSv2 already get only their remaining steps. */
    readonly resume?: boolean | undefined
    /** Renews names in grace first, for this long. */
    readonly renew?: {
      readonly duration: bigint
      readonly paymentToken?: Registration.PaymentToken | undefined
    } | undefined
  }

  /**
   * What planning `Migration.migrate` fails with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | InputError.InputError
    | NameError.NameError
    | AuthorizationError.AuthorizationError
    | ConfigError.ConfigError
    | MigrationError.MigrationError
    | RegistrationError.RegistrationError
    | ResolverError.ResolverError
    | WalletError.WalletError
}

/**
 * Migrates ENSv1 names to ENSv2 with their resolver, records and subnames.
 *
 * **Details**
 *
 * - Making the write reads nothing and never fails. Every check runs when it is prepared, simulated or sent.
 * - Names migrate parent first. A locked child moves into the WrapperRegistry its parent's migration creates, so a
 *   parent and its locked children can go in one plan. `migrateParents` adds missing parents.
 * - Before signing it refuses a name that cannot migrate with `MigrationError` (`NotEligible`), naming its blockers,
 *   and a name on ENSv2 already with `AlreadyMigrated`, unless `resume`.
 * - An empty `names`, or an `owner` or `resolver` that is not an address, fails with `InputError`, and a resolver
 *   without code with `ResolverError` (`ResolverNotDeployed`).
 * - A name in grace needs `renew`: its renewal goes first in the plan.
 * - Records are copied to the new resolver, and fail closed: a key that cannot be read fails with `RecordsUnknown`
 *   unless `allowIncompleteRecords`.
 * - After the last step confirms, ensforge reads each name's ENSv2 state, and fails with `VerificationFailed` when it
 *   differs from the plan.
 *
 * **Gotchas**
 *
 * - Without a batching wallet or an HCA, the steps after the transfer are separate transactions (`NOT_ATOMIC`). An
 *   interrupted migration finishes with `resume: true`.
 * - Abandoned emancipated children stay on ENSv1 until their NameWrapper expiry: ENSv2 resolves them through the
 *   ENSv1 resolver until then.
 * - `"owned"` from an EOA is the signer's own resolver.
 * - Subname records stay on their ENSv1 resolvers. Public keys and DNS records are not copied.
 *
 * **Example** (Migrating a name, keeping its resolver)
 *
 * ```ts import.meta.vitest
 * import { Migration } from "@ensforge/sdk"
 *
 * const write = Migration.migrate({ names: "nick.eth", resolver: "keep" })
 *
 * write.operation // => "Migration.migrate"
 * ```
 *
 * **Example** (A locked parent and its children, with records on a new resolver)
 *
 * ```ts
 * import { Ensforge, Migration, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * const { value } = await Write.send(ens, Migration.migrate({
 *   names: ["parent.eth", "child.parent.eth"],
 *   resolver: "new"
 * }))
 * console.log(value.names, value.leftBehind)
 * ```
 *
 * **Example** (Resuming an interrupted migration)
 *
 * ```ts
 * import { Ensforge, Migration, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * await Write.send(ens, Migration.migrate({ names: "nick.eth", resume: true }))
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const migrate = (options: migrate.Options): Write.Write<Output, migrate.ErrorType> =>
  writes.lazy(
    "Migration.migrate",
    options,
    () => import("./internal/migration/plan.ts").then((planner) => planner.migrate(options))
  ) as Write.Write<Output, migrate.ErrorType>
