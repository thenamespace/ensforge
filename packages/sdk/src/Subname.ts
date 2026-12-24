/**
 * Subnames: the writes that create, update and remove the names under a name you hold, on ENSv1 and ENSv2.
 *
 * @stability stable
 * @since 1.3.0
 */
import type { Address } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as IndexerError from "./IndexerError.ts"
import type * as InputError from "./InputError.ts"
import * as writes from "./internal/write/write.ts"
import type * as NameError from "./NameError.ts"
import type * as Records from "./Records.ts"
import type * as ResolverError from "./ResolverError.ts"
import type * as Role from "./Role.ts"
import type * as WalletError from "./WalletError.ts"
import type * as Wrapper from "./Wrapper.ts"
import type * as Write from "./Write.ts"

/**
 * Types of `Subname.create`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace create {
  /**
   * What `Subname.create` creates.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** The subname, such as `app.alice.eth`. Its label must be known: not `[labelhash]`. */
    readonly name: string
    /** Who holds the subname. The signer by default. */
    readonly owner?: Address | undefined
    /**
     * The subname's resolver: an address, `"parent"` for the parent's own resolver, or `null` for none. By default a
     * new PermissionedResolver granting the owner every role, or ENSv1's public resolver on a deployment without
     * ENSv2.
     */
    readonly resolver?: Address | "parent" | null | undefined
    /** Records to write for the subname. They need a resolver. */
    readonly records?: Omit<Records.Changes, "pubkey"> | undefined
    /**
     * When the subname expires, in seconds since the epoch. ENSv2: never by default. Wrapped ENSv1: the parent's
     * expiry by default, and at most that.
     */
    readonly expiry?: bigint | undefined
    /** NameWrapper fuses to burn on the subname, under a wrapped ENSv1 parent. */
    readonly fuses?: ReadonlyArray<Wrapper.Fuse> | undefined
    /** ENSv2: the owner's roles on the subname's token, as names or a bitmap. The registration roles by default. */
    readonly roles?: ReadonlyArray<Role.RegistryName> | bigint | undefined
    /**
     * ENSv2: when the parent has no subregistry yet, deploy it emancipated: the parent's holder keeps no power to
     * take its subnames back.
     */
    readonly emancipate?: boolean | undefined
    /** Update the subname when it exists instead of failing with `NameError` (`NameNotAvailable`). */
    readonly upsert?: boolean | undefined
  }

  /**
   * What planning `Subname.create` fails with.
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
 * Creates a subname under a name the signer holds, or updates it with `upsert`.
 *
 * **Details**
 *
 * - ENSv2: the subname is registered in the parent's subregistry. A parent without one gets a new UserRegistry,
 *   deployed and attached in the same plan (`plan.deploys` lists it).
 * - An ENSv2 subname gets the registration roles, never expires, and gets its own PermissionedResolver granting the
 *   owner every role, unless options say otherwise.
 * - ENSv1: the parent's registry or NameWrapper writes the subname. On a deployment without ENSv2 it gets ENSv1's
 *   public resolver by default. The NameWrapper takes labels of at most 255 bytes: `InputError` (`InvalidName`).
 * - Records on an existing resolver for another owner: the subname is created for the signer, gets its records, and
 *   is then handed to `owner`; fuses burn last, since `cannotTransfer` would block the hand-over. An HCA takes no
 *   NameWrapper tokens, so through `Hca.route` this fails with `InputError` (`InvalidArgument`) under a wrapped parent.
 * - An upsert changes only what it is given. An ENSv1 subname keeps its owner unless `owner` is given, and gets its
 *   records before a new owner. Emancipating one without `expiry` extends it to its parent's. An existing ENSv2
 *   subname refuses `owner`, `roles` and `emancipate` with `NameError` (`UnsupportedProtocol`).
 * - Under a migrated locked parent, a subname the NameWrapper still records as emancipated fails with `NameError`
 *   (`NameRequiresMigration`) until its NameWrapper expiry passes.
 *
 * **Gotchas**
 *
 * - An ENSv2 subname's owner changes only through `Name.transfer`.
 * - An ENSv2 subname that never expires cannot get an expiry later.
 * - Changing an ENSv2 subname's expiry needs the `renew` role at its registry's root on contracts-v2 v2.0.2.
 * - A parent whose subregistry is set while the plan waits fails it with `PlanError` (`PlanStale`) instead of
 *   replacing that subregistry.
 *
 * **Example** (A subname with records)
 *
 * ```ts import.meta.vitest
 * import { Subname, Write } from "@ensforge/sdk"
 *
 * const write = Subname.create({ name: "app.alice.eth", records: { texts: { url: "https://alice.dev" } } })
 *
 * write.operation // => "Subname.create"
 * Write.isWrite(write) // => true
 * ```
 *
 * **Example** (A subname for someone else)
 *
 * ```ts
 * import { Ensforge, Subname, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * await Write.send(ens, Subname.create({ name: "bob.alice.eth", owner: "0xB0b…", resolver: "parent" }))
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const create = (options: create.Options): Write.Write<void, create.ErrorType> =>
  writes.lazy(
    "Subname.create",
    options,
    () => import("./internal/subname/createPlan.ts").then((planner) => planner.create(options))
  ) as Write.Write<
    void,
    create.ErrorType
  >

/**
 * Types of `Subname.update`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace update {
  /**
   * What `Subname.update` changes. Whatever is left out keeps its current value.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /** ENSv1: the subname's new holder. */
    readonly owner?: Address | undefined
    /** The subname's resolver; `null` removes it. */
    readonly resolver?: Address | null | undefined
    /** A later expiry, in seconds since the epoch: wrapped ENSv1 and ENSv2 subnames. */
    readonly expiry?: bigint | undefined
  }

  /**
   * What planning `Subname.update` fails with.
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
 * Changes a subname's owner, resolver or expiry, from its parent or as its holder.
 *
 * **Details**
 *
 * - ENSv1: ensforge picks the call sequence the NameWrapper and the registry accept for the signer: the parent's
 *   route first, then the holder's. Without one it fails before signing with the first requirement the signer misses.
 * - Under an unwrapped parent, a resolver change keeps a wrapped subname wrapped. An owner change by the parent alone
 *   rewrites it in the registry, and the plan warns `WRAPPER_TOKEN_STRANDED`: the holder's token controls nothing.
 * - Under a wrapped parent, only the holder changes an unwrapped subname: the parent fails with `NameError`
 *   (`NameNotWrapped`).
 * - An emancipated subname that expired fails with `NameError` (`NameExpired`): create it again instead.
 * - ENSv2: `owner` fails with `NameError` (`UnsupportedProtocol`); use `Name.transfer`. `expiry` needs the `renew`
 *   role at the registry's root, and never reduces the expiry.
 * - A Basenames or Linea subname changes on its L2: its holder's calls first, else its parent's. A Basenames subname
 *   has no expiry: `expiry` fails with `ConfigError` (`UnsupportedOnDeployment`). Celonames, Durin and Namespace
 *   subnames fail with `NameError` (`NameExternal`): their namespace's app changes them. Move one with `Name.transfer`.
 *
 * **Example** (Moving a subname's resolver)
 *
 * ```ts import.meta.vitest
 * import { Subname } from "@ensforge/sdk"
 *
 * Subname.update({ name: "app.alice.eth", resolver: null }).operation // => "Subname.update"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const update = (options: update.Options): Write.Write<void, update.ErrorType> =>
  writes.lazy(
    "Subname.update",
    options,
    () => import("./internal/subname/updatePlan.ts").then((planner) => planner.update(options))
  ) as Write.Write<void, update.ErrorType>

/**
 * Types of `Subname.remove`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace remove {
  /**
   * What `Subname.remove` removes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /** Remove an ENSv1 subname even when the indexer lists subnames under it. */
    readonly allowOrphanedSubnames?: boolean | undefined
  }

  /**
   * What planning `Subname.remove` fails with.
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
    | IndexerError.IndexerError
    | WalletError.WalletError
}

/**
 * Removes a subname: its owner and resolver are cleared, or, on ENSv2, it is unregistered.
 *
 * **Details**
 *
 * - ENSv1: the parent's route first, then the holder's. Under a wrapped parent, a subname the NameWrapper does not
 *   hold is wrapped to the signer and deleted in one step, which needs a wallet with atomic EIP-5792 batches (or a
 *   route): otherwise `WalletError` (`WalletBatchUnsupported`) before anything is sent.
 * - ENSv1 subnames of the subname keep resolving once it is gone. With an indexer, a subname that has subnames fails
 *   with `NameError` (`NameHasSubnames`) unless `allowOrphanedSubnames`; without one, the plan warns
 *   `SUBNAMES_UNCHECKED`. The indexer may lag the chain.
 * - The parent removing a wrapped subname under an unwrapped parent warns `WRAPPER_TOKEN_STRANDED`.
 * - ENSv2: `unregister` drops the subname's subregistry, so its subnames stop resolving.
 * - A Basenames or Linea subname is removed on its L2: by its parent, else by its holder. Celonames, Durin and
 *   Namespace subnames fail with `NameError` (`NameExternal`).
 *
 * **Example** (Removing a subname)
 *
 * ```ts import.meta.vitest
 * import { Subname } from "@ensforge/sdk"
 *
 * Subname.remove({ name: "app.alice.eth" }).operation // => "Subname.remove"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const remove = (options: remove.Options): Write.Write<void, remove.ErrorType> =>
  writes.lazy(
    "Subname.remove",
    options,
    () => import("./internal/subname/removePlan.ts").then((planner) => planner.remove(options))
  ) as Write.Write<void, remove.ErrorType>
