/**
 * Who may change a name and its records: the permission engine every write uses to refuse before signing, and the
 * write that grants record access.
 *
 * **Details**
 *
 * `Permission.check` and `Permission.get` read the same facts and run the same rules as the writes. When a write is
 * refused for lack of authorization, `Permission.check` for the same operation and account gives the same
 * `AuthorizationError` reason.
 *
 * @stability stable
 * @since 1.3.0
 */
import type { Address, Hex } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as InputError from "./InputError.ts"
import * as explainer from "./internal/permission/explain.ts"
import * as reads from "./internal/permission/summary.ts"
import { run } from "./internal/run.ts"
import * as writes from "./internal/write/write.ts"
import type * as Name from "./Name.ts"
import type * as NameError from "./NameError.ts"
import type * as Records from "./Records.ts"
import type * as ResolverError from "./ResolverError.ts"
import type * as Wrapper from "./Wrapper.ts"
import type * as Write from "./Write.ts"

/**
 * A change to a name, checked against the registry, registrar or NameWrapper that holds it.
 *
 * **Details**
 *
 * - `setResolver`, `setTtl`, `transfer`: the name's resolver, TTL and holder (`Resolver.set`, `Name.setTtl`,
 *   `Name.transfer`).
 * - `approve`: the name's token approval. A wrapped name's NameWrapper owner, or a `.eth` second-level name's
 *   registrant.
 * - `setManager`, `reclaim`: an ENSv1 name's registry owner, and a `.eth` second-level name's registrant taking it
 *   back (`Name.setManager`, `Name.reclaim`).
 * - `clearRecord`: an ENSv1 holder clearing its owner, resolver and TTL in one call.
 * - `manageSubnames`: an ENSv1 holder writing its subnames' records from the parent side (`Subname.create`).
 * - `setSubregistry`, `unregister`: an ENSv2 name's registry roles (`Registry.attach`, `Subname.remove`).
 * - `renew`: an ENSv2 name's `renew` role, which contracts-v2 v2.0.2 checks at the registry's root only, or a wrapped
 *   name's holder extending its expiry once the parent burned `canExtendExpiry`. Anyone may renew a `.eth`
 *   second-level name through the registrar; that is not this operation.
 * - `unwrap`, `burnFuses`: a wrapped name's NameWrapper owner unwrapping it or burning its own fuses.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type NameOperation =
  | "setResolver"
  | "setTtl"
  | "transfer"
  | "approve"
  | "setManager"
  | "reclaim"
  | "clearRecord"
  | "manageSubnames"
  | "setSubregistry"
  | "unregister"
  | "renew"
  | "unwrap"
  | "burnFuses"

/**
 * A record on the name's resolver.
 *
 * **Details**
 *
 * - `address` takes a coin as `Records.Selection` does: a symbol (`"btc"`) or a coin type.
 * - `abi` checks one content type: JSON (`1n`) by default.
 * - `link` replaces the name's whole record set: clearing it, or linking it to another name's records. A
 *   PermissionedResolver checks it at its root only.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RecordOperation =
  | { readonly record: "text" | "data"; readonly key: string }
  | { readonly record: "address"; readonly coin: string | bigint }
  | { readonly record: "abi"; readonly contentType?: bigint | undefined }
  | { readonly record: "interface"; readonly interfaceId: Hex }
  | { readonly record: "contentHash" | "name" | "pubkey" | "link" }

/**
 * Any operation `Permission.check` answers for.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Operation = NameOperation | RecordOperation

/**
 * Why an account may make a change.
 *
 * **Details**
 *
 * - `owner`: it holds the name, or for records, it is the owner the resolver checks.
 * - `operator`: the holder approved it for all its names on the contract.
 * - `approved`: it is the approved address of a `.eth` second-level name's registrar token.
 * - `delegate`: the owner approved it for this name on a PublicResolver.
 * - `roles`: it holds the ENSv2 registry or PermissionedResolver roles.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Authority = "owner" | "operator" | "approved" | "delegate" | "roles"

/**
 * The answer for one operation.
 *
 * **Details**
 *
 * - `allowed: true`: the account may make the change; `via` says why.
 * - `allowed: false` with an `error`: the contract would refuse the account. A write of this operation fails with the
 *   same `AuthorizationError` before signing.
 * - `allowed: false` without an `error`: the change cannot happen for another reason, given in `detail`: the name is
 *   not registered, expired or unreachable, the operation does not apply to it, or its resolver takes no writes. The
 *   write fails with its own error.
 * - `allowed: null`: the resolver's permission model cannot be read, such as a custom resolver's.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Check =
  | {
    readonly allowed: true
    readonly via: Authority
    /** The contract that enforces the operation. */
    readonly contract: Address
    /** The ENSv2 resource the roles were found on; `null` for root roles and other authorities. */
    readonly resource: bigint | null
  }
  | {
    readonly allowed: false
    readonly contract: Address | null
    /** The ENSv2 resource the missing roles are checked on; `null` when not checked on one. */
    readonly resource: bigint | null
    /** The names of the roles the account lacks; empty when it lacks no role. */
    readonly missing: ReadonlyArray<string>
    readonly error: AuthorizationError.AuthorizationError | null
    readonly detail: string | null
  }
  | { readonly allowed: null; readonly contract: Address; readonly detail: string }

/**
 * Record access as `Permission.get` reports it, shaped like the selection asked for: `true`, `false` or `null`
 * (unknown) for each record, or for each key of keyed records.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface RecordAccess {
  readonly texts?: Readonly<Record<string, boolean | null>> | undefined
  /** Keyed by the coin as given. */
  readonly addresses?: Readonly<Record<string, boolean | null>> | undefined
  readonly contentHash?: boolean | null | undefined
  /** Every content type asked for. */
  readonly abi?: boolean | null | undefined
  readonly pubkey?: boolean | null | undefined
  readonly nameRecord?: boolean | null | undefined
  readonly interfaces?: Readonly<Record<Hex, boolean | null>> | undefined
  readonly data?: Readonly<Record<string, boolean | null>> | undefined
}

/**
 * What an account may do with a name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Summary {
  readonly account: Address
  readonly status: Name.Status
  /** Each name operation: `true`, `false`, or `null` when unknown. */
  readonly can: { readonly [K in NameOperation]: boolean | null }
  /** The records asked for with `records`. */
  readonly records?: RecordAccess | undefined
  /** The NameWrapper fuses burned on the name; empty when it is not wrapped. */
  readonly fuses: ReadonlyArray<Wrapper.Fuse>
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
 * Types of `Permission.check`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace check {
  /**
   * What `Permission.check` checks.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.ReadOptions & {
    readonly name: string
    readonly operation: Operation
    /** The account to check. The client's signer by default. */
    readonly account?: Address | undefined
  }
}

/**
 * Checks whether an account may perform one operation on a name or its records.
 *
 * **Details**
 *
 * - It reads the name, then what the operation needs in one batched round: approvals, roles, fuses and the resolver's
 *   permission model.
 * - A write refused before signing fails with the same `AuthorizationError` reason as this check's `error`.
 * - Fails with `WalletError` (`WalletNotConfigured`) without `account` on a client without a signer, and with
 *   `InputError` for an unknown operation, coin or interface ID.
 *
 * **Gotchas**
 *
 * - The answer holds for the block read. Simulation still decides at send time.
 * - Names in an L2 namespace answer `allowed: false` without an `error`: their L2 contracts check the signer.
 *
 * **Example** (Can this account set a record?)
 *
 * ```ts
 * import { Ensforge, Permission } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const check = await Permission.check(ens, {
 *   name: "nick.eth",
 *   operation: { record: "text", key: "url" },
 *   account: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5"
 * })
 * if (check.allowed === false) console.log(check.error?.reason.code ?? check.detail)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const check = (ens: Ensforge.Ensforge, options: check.Parameters & SignalOption): Promise<Check> =>
  run(reads.check(ens, options), options)

/**
 * Types of `Permission.get`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace get {
  /**
   * What `Permission.get` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.ReadOptions & {
    readonly name: string
    /** The account to check. The client's signer by default. */
    readonly account?: Address | undefined
    /** Records to check too, selected as `Records.get` selects them. */
    readonly records?: Records.Selection | undefined
  }
}

/**
 * Reads what an account may do with a name: every name operation, the records asked for, and the fuses burned.
 *
 * **Details**
 *
 * - Every answer comes from one round of reads, as `Permission.check` would give it for each operation.
 * - `can` says `false` for operations that do not apply to the name, such as `unwrap` on an ENSv2 name.
 *
 * **Example** (What may this account do?)
 *
 * ```ts
 * import { Ensforge, Permission } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const summary = await Permission.get(ens, {
 *   name: "nick.eth",
 *   account: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5",
 *   records: { texts: ["url", "avatar"] }
 * })
 * console.log(summary.can.transfer, summary.records?.texts?.url)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = (ens: Ensforge.Ensforge, options: get.Parameters & SignalOption): Promise<Summary> =>
  run(reads.get(ens, options), options)

/**
 * An ENSv2 change `Permission.explain` explains beyond the operations `Permission.check` answers.
 *
 * **Details**
 *
 * - `createSubnames`: the `registrar` role at the root of the name's subregistry (`Subname.create`).
 * - `upgradeRegistry`: the `upgrade` role at the root of the name's subregistry (`Registry.upgrade`).
 * - `grantRoles`: granting and revoking the name's registry roles: each role's admin role on the name's token or at
 *   its registry's root (`Role.grant`, `Role.revoke`).
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RegistryAction = "createSubnames" | "upgradeRegistry" | "grantRoles"

/**
 * A change `Permission.explain` explains: an operation, or an ENSv2 registry action.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Action = Operation | RegistryAction

/**
 * An account that may perform an action, and why.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Holder {
  readonly address: Address
  readonly via: Authority
  /** The ENSv2 resource the roles were found on; `null` for root roles and other authorities. */
  readonly resource: bigint | null
  /** Why, as a phrase that follows the address: `"holds setResolver on the name's token"`. */
  readonly reason: string
}

/**
 * The asked account's answer for one action: its `Check`, a sentence saying why, and its HCA when only the HCA may act.
 *
 * **Details**
 *
 * - `reason`: why it may act, or what it lacks: the `AuthorizationError` message, or why no one may.
 * - `hca`: the account's HCA when the account may not act and its HCA may. Send the write through `Hca.route`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type AccountCheck = Check & { readonly reason: string; readonly hca: Address | null }

/**
 * One action on the name: the rule, who may perform it, and the asked account's answer.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ActionExplanation {
  readonly action: Action
  /** Who the contract lets perform it, in one sentence. */
  readonly rule: string
  /** The contract that enforces it; `null` when none does, such as without a resolver. */
  readonly contract: Address | null
  /** Why no account may perform it, such as a burned fuse or the name's status; `null` otherwise. */
  readonly blocked: string | null
  /** The accounts that may perform it, owners first, each checked on chain. */
  readonly holders: ReadonlyArray<Holder>
  /** The answer for `account`; `null` without one. */
  readonly account: AccountCheck | null
}

/**
 * Who may do what with a name, and why.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Explanation {
  readonly name: string
  readonly status: Name.Status
  readonly protocol: "v1" | "v2"
  readonly wrapped: boolean
  /** The NameWrapper fuses burned on the name; empty when it is not wrapped. */
  readonly fuses: ReadonlyArray<Wrapper.Fuse>
  /**
   * Where the holders came from. `"chain"`: the accounts the chain names (holder, manager, registrant, the registrar
   * token's approved address, the owner the resolver checks) and `account`. `"indexer"`: those and every account the
   * indexer lists with permissions over the name.
   */
  readonly holdersFrom: "chain" | "indexer"
  readonly account: Address | null
  /** The asked account's HCA, checked too; `null` without an account or HCAs on the chain. */
  readonly hca: Address | null
  /** The actions that apply to the name, then its records. Empty when no registry holds it. */
  readonly actions: ReadonlyArray<ActionExplanation>
}

/**
 * Types of `Permission.explain`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace explain {
  /**
   * What `Permission.explain` explains.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.ReadOptions & {
    readonly name: string
    /** An account to answer for: what it may do, and what it lacks. */
    readonly account?: Address | undefined
    /**
     * The records to explain, selected as `Records.get` selects them. The `avatar` text, the ETH address and the
     * content hash by default.
     */
    readonly records?: Records.Selection | undefined
    /**
     * Where to find holders: `"chain"` only, or the client's indexer too. `"indexer"` when the client has one.
     */
    readonly holders?: "chain" | "indexer" | undefined
  }
}

/**
 * Explains who may do what with a name, and why: every action that applies to it, and its records, with the rule,
 * the accounts that may perform it and the asked account's answer.
 *
 * **Details**
 *
 * - The actions follow the name's model: an ENSv1 name's registry manager and `.eth` registrant, a wrapped name's
 *   NameWrapper owner and fuses, an ENSv2 name's token holder and registry roles, and the resolver's owner, approvals
 *   or PermissionedResolver roles for records.
 * - Every holder is checked on chain with the engine `Permission.check` uses. The indexer only nominates accounts:
 *   operators and role holders, which the chain cannot list.
 * - With `account`, each action answers for it, as `Permission.check` would, with its reason. When the account's HCA
 *   may act and the account may not, `hca` names it.
 * - Fails with `ConfigError` (`IndexerNotConfigured`) for `holders: "indexer"` on a client without an indexer, and
 *   with the indexer's errors when it fails.
 *
 * **Gotchas**
 *
 * - Holders are as complete as their sources. Without an indexer, operators and role holders other than `account`
 *   are missing. A PublicResolver's delegates are never listed.
 * - The answer holds for the block read. The indexer may lag it.
 *
 * **Example** (Who may change a name, and may this account?)
 *
 * ```ts
 * import { Ensforge, Permission } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const explanation = await Permission.explain(ens, {
 *   name: "nick.eth",
 *   account: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5"
 * })
 * for (const { action, rule, holders, account } of explanation.actions) {
 *   console.log(action, rule, holders.map((holder) => `${holder.address} ${holder.reason}`), account?.reason)
 * }
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const explain = (ens: Ensforge.Ensforge, options: explain.Parameters & SignalOption): Promise<Explanation> =>
  run(explainer.explain(ens, options), options)

/**
 * Types of `Permission.setRecordAccess`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace setRecordAccess {
  /**
   * What `Permission.setRecordAccess` grants or revokes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /** The account that gets, or loses, the access. */
    readonly grantee: Address
    /**
     * The records, selected as `Records.get` selects them, or `"all"`. On a PermissionedResolver each keyed record is
     * a role on its key; content hash, name and `abi: true` are root roles. `"all"` by default.
     */
    readonly records?: Records.Selection | "all" | undefined
    /** Confirms a grant that reaches beyond the records named: every record, or every name on the resolver. */
    readonly allowScopeWidening?: boolean | undefined
    /** Revokes the access instead of granting it. */
    readonly revoke?: boolean | undefined
  }

  /**
   * What planning `Permission.setRecordAccess` fails with.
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
 * Grants or revokes an account's access to a name's records on its resolver.
 *
 * **Details**
 *
 * - On a PermissionedResolver it grants the setter roles: on each record's key (`grantSetterRoles`), or at the root
 *   for `"all"`, content hash, name and `abi: true`. Without the admin role of a role, it fails with
 *   `AuthorizationError` (`CannotGrantRoles`) before signing.
 * - On a PublicResolver it approves `grantee` as the name's delegate (`approve`), which writes every record of the
 *   name. Only the owner the resolver checks may approve: anyone else fails with `AuthorizationError` (`NotOwner`).
 * - Access to all records, and any delegate, needs `allowScopeWidening: true`: otherwise `InputError`
 *   (`InvalidArgument`). Revoking never does.
 * - A name without a resolver fails with `ResolverError` (`ResolverNotFound`). A resolver that takes no grants, such
 *   as a bridge, an older PublicResolver or a custom resolver, fails with `ResolverError`
 *   (`ResolverProfileUnsupported`), as do public keys on a PermissionedResolver.
 *
 * **Gotchas**
 *
 * - PermissionedResolver roles are not per name (KL-27). A role on the `url` text key lets the grantee write `url`
 *   for every name on that resolver, and a root role every record of every name on it.
 * - A PublicResolver delegate is approved by the current owner. When the name changes hands, the delegate loses its
 *   access.
 *
 * **Example** (Grant a collaborator one text record)
 *
 * ```ts import.meta.vitest
 * import { Permission } from "@ensforge/sdk"
 *
 * const write = Permission.setRecordAccess({
 *   name: "alice.eth",
 *   grantee: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
 *   records: { texts: ["url"] }
 * })
 *
 * write.operation // => "Permission.setRecordAccess"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setRecordAccess = (
  options: setRecordAccess.Options
): Write.Write<void, setRecordAccess.ErrorType> =>
  writes.lazy(
    "Permission.setRecordAccess",
    options,
    () => import("./internal/permission/recordAccess.ts").then((planner) => planner.setRecordAccess(options))
  ) as Write.Write<void, setRecordAccess.ErrorType>
