/**
 * ENSv2 registries: what a registry is, its parent and canonical name, and whether it can be upgraded; and the writes
 * that deploy, attach, describe, upgrade and replace them.
 *
 * @stability stable
 * @since 1.3.0
 */
import type { Address } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as IndexerError from "./IndexerError.ts"
import type * as InputError from "./InputError.ts"
import * as reads from "./internal/registry/inspect.ts"
import { run } from "./internal/run.ts"
import * as writes from "./internal/write/write.ts"
import type * as NameError from "./NameError.ts"
import type * as Role from "./Role.ts"
import type * as WalletError from "./WalletError.ts"
import type * as Write from "./Write.ts"

/**
 * What an ENSv2 registry is.
 *
 * **Details**
 *
 * - `root`: the root registry, which holds top-level names.
 * - `eth`: the `.eth` registry.
 * - `user`: a registry that holds a name's subnames, such as one from `Registry.deploy`.
 * - `wrapper`: the registry of a name migrated from the NameWrapper.
 * - `unknown`: any other contract, or an address without code.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Kind = "root" | "eth" | "user" | "wrapper" | "unknown"

/**
 * Why a registry cannot be upgraded to the deployment's latest implementation.
 *
 * **Details**
 *
 * - `up-to-date`: it already runs the latest implementation.
 * - `not-approved`: the latest implementation does not accept the current one (`canUpgradeFrom`), or the registry is
 *   emancipated and its upgrade set does not list the latest one. Registries created before contracts-v2 #505 stay on
 *   their implementation (KL-23).
 * - `unauthorized`: the account read with lacks the `upgrade` root role.
 * - `not-upgradeable`: ensforge knows no upgrade target for this kind of registry, or it is not a proxy.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type UpgradeBlocker = "up-to-date" | "not-approved" | "unauthorized" | "not-upgradeable"

/**
 * Which implementation build a registry runs, by the deployment profile.
 *
 * **Details**
 *
 * - `latest`: the deployment's latest implementation for its kind.
 * - `earlier`: an implementation ENS deployed before the latest one. It accepts no upgrade back, so a registry that
 *   ever ran other code would still show it in `implementation`.
 * - `untrusted`: an earlier implementation that accepts an upgrade from any implementation (contracts-v2 before #487).
 *   Whoever holds the root `upgrade` role can run other code and upgrade back, so neither the implementation nor the
 *   registry's state proves what code ran. The ENS Explorer refuses to verify these registries.
 * - `unlisted`: an implementation the deployment profile does not list, which may be any code.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Build = "latest" | "earlier" | "untrusted" | "unlisted"

/**
 * An ENSv2 registry.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Info {
  readonly address: Address
  readonly kind: Kind
  /** The implementation behind the proxy; `null` when the registry is not a proxy. */
  readonly implementation: Address | null
  /** The registry above it and the label it sits under, as `setParent` recorded them. */
  readonly parent: { readonly registry: Address; readonly label: string } | null
  /** The name whose subnames the registry holds, such as `nick.eth`; `null` when no name reaches it. */
  readonly canonicalName: string | null
  /** The ERC-1155 metadata URI. */
  readonly uri: string | null
  /** The contract that renders token metadata instead of `uri`. */
  readonly renderer: Address | null
  /** No root role holder can take subnames back: unregister them, repoint them or move their control. */
  readonly emancipated: boolean
  /** Which build its implementation is; `null` when it is not a user or wrapper registry behind a proxy. */
  readonly build: Build | null
  readonly upgrade: {
    /** The deployment's latest implementation for this kind of registry. */
    readonly latest: Address | null
    readonly eligible: boolean
    readonly blocker: UpgradeBlocker | null
  }
}

/**
 * A registry, given by address or as a name's subregistry: the registry that holds the name's subnames. Exactly one of
 * `name` and `registry`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Target =
  | { readonly name: string; readonly registry?: undefined }
  | { readonly registry: Address; readonly name?: undefined }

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
 * Types of `Registry.get`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace get {
  /**
   * What `Registry.get` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & Target & {
    /** Checks whether this account may upgrade the registry: `upgrade.blocker` is `unauthorized` when not. */
    readonly account?: Address | undefined
    /** Fail with `NameError` (`RegistryNotFound`) instead of answering `null` when the name has no subregistry. */
    readonly strict?: boolean | undefined
  }
}

/**
 * Describes an ENSv2 registry: its kind, implementation and build, parent, canonical name, metadata URI and upgrade
 * status.
 *
 * **Details**
 *
 * - With `name`, it describes the name's subregistry, which holds its subnames. It returns `null` when the name has
 *   none, and fails with `NameError` (`RegistryNotFound`) instead with `strict`.
 * - The kind comes from the deployment's addresses and ERC-165: an address that is no registry is `unknown`.
 * - With `account`, `upgrade.blocker` also says whether that account may upgrade it.
 * - `build` says whether ensforge knows the implementation, and whether it could have run other code and come back.
 *
 * **Example** (Describing a name's subregistry)
 *
 * ```ts
 * import { Ensforge, Registry } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const registry = await Registry.get(ens, { name: "nick.eth" })
 * console.log(registry?.kind, registry?.upgrade.eligible)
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
 * Types of `Registry.deploy`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace deploy {
  /**
   * What `Registry.deploy` deploys.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** Gets every root role of the registry. The signer by default. */
    readonly owner?: Address | undefined
    /** More accounts and the registry roles they get at its root, as names or a bitmap. */
    readonly grants?:
      | ReadonlyArray<{ readonly account: Address; readonly roles: ReadonlyArray<Role.RegistryName> | bigint }>
      | undefined
    /**
     * Leaves the owner without the roles that take subnames back (`canTransferAdmin`, `setSubregistry`, `setResolver`,
     * `unregister` and their admin roles), so subnames are safe from it. `false` by default.
     */
    readonly emancipated?: boolean | undefined
    /** An ENSv2 name to make the new registry the subregistry of, in the same plan. */
    readonly attachTo?: string | undefined
    /** Replace the subregistry `attachTo` already has. */
    readonly replace?: boolean | undefined
    /** Picks the registry's address with the deploying account. Random by default. */
    readonly salt?: bigint | undefined
  }

  /**
   * What `Registry.deploy` returns once sent.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Value {
    /** The new registry's address. */
    readonly registry: Address
  }

  /**
   * What planning `Registry.deploy` fails with.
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
    | WalletError.WalletError
}

/**
 * Deploys an ENSv2 UserRegistry through the VerifiableFactory, optionally as a name's subregistry.
 *
 * **Details**
 *
 * - The registry's address is known before sending: it is in `plan.deploys`, and the result's `value.registry`.
 * - `owner` gets every root role but `wasReserved`; with `emancipated`, none of the roles that take subnames back.
 * - With `attachTo`, the plan also makes the registry the name's subregistry and records its parent (`setParent`).
 *   When the deploying account is not the owner, it also gets the root `setParent` role, and keeps it.
 * - A name that already has a subregistry fails with `NameError` (`SubregistryExists`) unless `replace`.
 * - Fails with `ConfigError` (`UnsupportedOnDeployment`) on a deployment without ENSv2.
 *
 * **Gotchas**
 *
 * - `SubregistryExists` is checked when the plan is made. When the name's label is known, a subregistry set or changed
 *   before the step is sent fails it with `PlanError` (`PlanStale`).
 * - The address depends on the deploying account and `salt`: send the plan from the account it was prepared for. A
 *   `salt` that account already used fails with `InputError` (`SaltTaken`).
 *
 * **Example** (A registry for a name's subnames)
 *
 * ```ts import.meta.vitest
 * import { Registry } from "@ensforge/sdk"
 *
 * const write = Registry.deploy({ attachTo: "alice.eth" })
 *
 * write.operation // => "Registry.deploy"
 * ```
 *
 * **Example** (Reading the new address)
 *
 * ```ts
 * import { Ensforge, Registry, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * const { value } = await Write.send(ens, Registry.deploy({ attachTo: "alice.eth" }))
 * console.log(value.registry)
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const deploy = (options: deploy.Options = {}): Write.Write<deploy.Value, deploy.ErrorType> =>
  writes.lazy(
    "Registry.deploy",
    options,
    () => import("./internal/registry/deployWrite.ts").then((planner) => planner.deploy(options))
  ) as Write.Write<deploy.Value, deploy.ErrorType>

/**
 * Types of `Registry.attach`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace attach {
  /**
   * What `Registry.attach` changes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /** The registry to hold the name's subnames; `null` detaches the current one. */
    readonly registry: Address | null
    /** Records the name as the registry's parent (`setParent`). `true` by default. */
    readonly setParent?: boolean | undefined
    /** Replace the subregistry the name already has. */
    readonly replace?: boolean | undefined
  }

  /**
   * What planning `Registry.attach` fails with.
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
}

/**
 * Makes a registry the subregistry of an ENSv2 name, or detaches it.
 *
 * **Details**
 *
 * - The registry must be a user or wrapper registry: an address that is no registry, the root registry and the `.eth`
 *   registry fail with `InputError` (`InvalidAddress`).
 * - A name that already has another subregistry fails with `NameError` (`SubregistryExists`) unless `replace`.
 * - `setParent` records the name as the registry's parent, so its canonical name is known. A name known only by its
 *   labelhash takes its label from the LabelStore; when not even that knows it, the plan skips `setParent` and warns
 *   `REGISTRY_PARENT_UNSET`.
 * - A registry on an older implementation warns `REGISTRY_UPGRADE_AVAILABLE`.
 * - An ENSv1 name fails with `NameError` (`UnsupportedProtocol`).
 *
 * **Gotchas**
 *
 * - One registry may sit under several names. Its subnames then resolve under each of them, and only the parent it
 *   records is canonical.
 *
 * **Example** (Attaching a registry)
 *
 * ```ts import.meta.vitest
 * import { Registry } from "@ensforge/sdk"
 *
 * const write = Registry.attach({ name: "alice.eth", registry: "0x5FbDB2315678afecb367f032d93F642f64180aa3" })
 *
 * write.operation // => "Registry.attach"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const attach = (options: attach.Options): Write.Write<void, attach.ErrorType> =>
  writes.lazy(
    "Registry.attach",
    options,
    () => import("./internal/registry/plans.ts").then((planner) => planner.attach(options))
  ) as Write.Write<void, attach.ErrorType>

/**
 * Types of `Registry.setUri`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace setUri {
  /**
   * What `Registry.setUri` changes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Options = Target & {
    /** The ERC-1155 metadata URI of the registry's tokens. */
    readonly uri: string
    /** The contract that renders token metadata instead; `null` removes it. The current one stays when unset. */
    readonly renderer?: Address | null | undefined
  }

  /**
   * What planning `Registry.setUri` fails with.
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
}

/**
 * Sets the metadata URI of a registry's tokens, and optionally the contract that renders it.
 *
 * **Details**
 *
 * - It needs the registry's root `setUri` role: otherwise `AuthorizationError` (`MissingRoles`) before signing.
 * - A name without a subregistry fails with `NameError` (`RegistryNotFound`).
 *
 * **Example** (Setting a URI)
 *
 * ```ts import.meta.vitest
 * import { Registry } from "@ensforge/sdk"
 *
 * Registry.setUri({ name: "alice.eth", uri: "https://alice.dev/{id}.json" }).operation // => "Registry.setUri"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setUri = (options: setUri.Options): Write.Write<void, setUri.ErrorType> =>
  writes.lazy(
    "Registry.setUri",
    options,
    () => import("./internal/registry/plans.ts").then((planner) => planner.setUri(options))
  ) as Write.Write<void, setUri.ErrorType>

/**
 * Types of `Registry.upgrade`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace upgrade {
  /**
   * What `Registry.upgrade` changes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Options = Target & {
    /** The implementation to run. The deployment's latest one for the registry's kind by default. */
    readonly implementation?: Address | undefined
  }

  /**
   * What planning `Registry.upgrade` fails with.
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
}

/**
 * Upgrades a registry to another implementation.
 *
 * **Details**
 *
 * - The target must accept an upgrade from the registry's current implementation (`canUpgradeFrom`), and an
 *   emancipated registry's upgrade set must list it: otherwise `InputError` (`UpgradeNotApproved`). Registries created
 *   before contracts-v2 #505 stay on their implementation (KL-23).
 * - It needs the registry's root `upgrade` role: otherwise `AuthorizationError` (`MissingRoles`) before signing.
 * - Upgrading to the implementation it already runs is `InputError` (`InvalidArgument`).
 * - The upgrade calls nothing after it, so it never trips `NestedUpgradeNotAllowed`.
 *
 * **Example** (Upgrading to the latest implementation)
 *
 * ```ts import.meta.vitest
 * import { Registry } from "@ensforge/sdk"
 *
 * Registry.upgrade({ name: "alice.eth" }).operation // => "Registry.upgrade"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const upgrade = (options: upgrade.Options): Write.Write<void, upgrade.ErrorType> =>
  writes.lazy(
    "Registry.upgrade",
    options,
    () => import("./internal/registry/plans.ts").then((planner) => planner.upgrade(options))
  ) as Write.Write<void, upgrade.ErrorType>

/**
 * Types of `Registry.replace`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace replace {
  /**
   * What `Registry.replace` replaces.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** The ENSv2 name whose subregistry is replaced. */
    readonly name: string
    /** Picks the new registry's address with the deploying account. Random by default. Not with `registry`. */
    readonly salt?: bigint | undefined
    /**
     * The registry an interrupted replacement of `name` deployed, to finish it: nothing is deployed, and only what the
     * registry lacks is copied.
     */
    readonly registry?: Address | undefined
  }

  /**
   * What `Registry.replace` returns once sent.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Value {
    /** The new registry's address: the one deployed, or `registry` when given. */
    readonly registry: Address
  }

  /**
   * What planning `Registry.replace` fails with.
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
 * Moves an ENSv2 name's subnames to a new UserRegistry on the deployment's latest implementation, and makes it the
 * name's subregistry.
 *
 * **Details**
 *
 * - Use it to leave a registry that cannot be upgraded or trusted, such as one whose `Registry.get` `build` is
 *   `untrusted` or `unlisted`.
 * - The new registry gets the old one's root roles. Each subname is registered again with its owner, expiry, resolver,
 *   subregistry and the roles every account holds on it. Reserved subnames stay reserved; expired and unregistered
 *   ones are not copied.
 * - The plan deploys the registry, copies the subnames, then switches the name's subregistry last, so the name
 *   resolves its subnames through the old registry until the switch.
 * - The subnames' own registries are moved under the new one (`setParent`) where the sender holds that role; others
 *   warn `SUBREGISTRY_PARENT_UNCHANGED`.
 * - The sender needs the name's `setSubregistry` role: otherwise `AuthorizationError` (`MissingRoles`). It holds every
 *   root role on the new registry while it copies, and gives back those the old registry did not give it.
 * - The registry's subnames and role holders come from the client's indexer, so it needs one: otherwise `ConfigError`
 *   (`IndexerNotConfigured`). Every value is read on chain, and the role holders must account for every role the
 *   registry counts: otherwise `IndexerError` (`IndexerBehind`), as when only some of a subname owner's several
 *   operators hold a role of the owner's themselves.
 * - An interrupted send continues with `Write.resume` while its progress is saved. Without it, pass the registry the
 *   first send deployed as `registry` (its address is in `plan.deploys`): the plan deploys nothing, skips what that
 *   registry already holds, copies the rest and switches. A subname copied before gets the resolver, subregistry,
 *   expiry and roles the old registry has now.
 * - `registry` must be a user registry with no parent or `name`'s, that gives every account but the sender the old
 *   registry's root roles, that holds no subname with another owner or status than the old one, and that gives no
 *   role the old one no longer does, such as one revoked since the first send: otherwise `InputError`
 *   (`InvalidArgument`), and a replacement without `registry` starts over. With copying left to do, the sender needs every root role on it: otherwise
 *   `AuthorizationError` (`MissingRoles`).
 *
 * **Gotchas**
 *
 * - A subname the indexer has not indexed yet is not copied. Wait for the indexer after registering subnames.
 * - An account other than a subname's owner holding admin roles on it fails with `AuthorizationError`
 *   (`CannotGrantRoles`): a registry gives a name's admin roles only to its owner.
 * - ERC-1155 approvals and the registry's metadata URI are not copied. A subname known only by its labelhash, whose
 *   label not even the LabelStore knows, fails with `InputError` (`InvalidArgument`).
 * - Only user registries can be replaced: a wrapper registry fails with `InputError` (`InvalidArgument`).
 * - Finishing into `registry` does not remove subnames it holds that the old registry dropped since.
 *
 * **Example** (Replacing a registry)
 *
 * ```ts import.meta.vitest
 * import { Registry } from "@ensforge/sdk"
 *
 * Registry.replace({ name: "alice.eth" }).operation // => "Registry.replace"
 * ```
 *
 * **Example** (Reading the new address)
 *
 * ```ts
 * import { Ensforge, Registry, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient, indexer })
 * const { value } = await Write.send(ens, Registry.replace({ name: "alice.eth" }))
 * console.log(value.registry)
 * ```
 *
 * **Example** (Finishing an interrupted replacement)
 *
 * ```ts
 * import { Ensforge, Registry, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient, indexer })
 * // The address the first send's plan deployed, from `plan.deploys`.
 * await Write.send(ens, Registry.replace({ name: "alice.eth", registry: "0x1111111111111111111111111111111111111111" }))
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const replace = (options: replace.Options): Write.Write<replace.Value, replace.ErrorType> =>
  writes.lazy(
    "Registry.replace",
    options,
    () => import("./internal/registry/replace.ts").then((planner) => planner.replace(options))
  ) as Write.Write<replace.Value, replace.ErrorType>
