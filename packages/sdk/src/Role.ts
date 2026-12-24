/**
 * The roles of ENSv2 registries and PermissionedResolvers: their tables, and bitmaps built from and read as role
 * names.
 *
 * **Details**
 *
 * Registry and resolver roles share bit positions: the bit of the resolver's `setAddr` is the registry's `registrar`.
 * So every helper takes the target whose table it reads, and refuses names of the other one. `from` returns a
 * `Result`; `fromUnsafe` throws its `InputError`. Both APIs export the same values.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Roles from "@ensforge/contracts/Roles"
import { dual } from "effect/Function"
import * as Result from "effect/Result"
import type { Address } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as ChainError from "./ChainError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as InputError from "./InputError.ts"
import * as reads from "./internal/role/get.ts"
import * as table from "./internal/role/table.ts"
import { run } from "./internal/run.ts"
import * as writes from "./internal/write/write.ts"
import type * as NameError from "./NameError.ts"
import type * as ResolverError from "./ResolverError.ts"
import type * as WalletError from "./WalletError.ts"
import type * as Write from "./Write.ts"

/**
 * The registry roles of contracts-v2 v2.0.2, as bitmaps.
 *
 * **Example** (A registry role)
 *
 * ```ts import.meta.vitest
 * import { Role } from "@ensforge/sdk"
 *
 * Role.registry.setResolver // => 16777216n
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const registry: typeof Roles.registry = Roles.registry

/**
 * The PermissionedResolver roles of contracts-v2 v2.0.2, as bitmaps.
 *
 * **Example** (A resolver role)
 *
 * ```ts import.meta.vitest
 * import { Role } from "@ensforge/sdk"
 *
 * Role.resolver.setText // => 16n
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const resolver: typeof Roles.resolver = Roles.resolver

/**
 * Every role and every admin role: the bitmap a PermissionedResolver's deployer grants its owner.
 *
 * **Example** (Every role includes each one)
 *
 * ```ts import.meta.vitest
 * import { Role } from "@ensforge/sdk"
 *
 * Role.has(Role.all, ["setText", "upgradeAdmin"], "resolver") // => true
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const all: bigint = Roles.enhancedAccessControl.allRoles

/**
 * The name of a registry role.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RegistryName = Roles.RegistryRole

/**
 * The name of a PermissionedResolver role.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ResolverName = Roles.ResolverRole

/**
 * The name of a registry or resolver role.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Name = RegistryName | ResolverName

/**
 * The names both tables define, with the same bit in each: `canName`, `upgrade` and their admin roles.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type SharedName = Extract<RegistryName, ResolverName>

/**
 * The contract a role bitmap belongs to.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Target = "registry" | "resolver"

/**
 * The role names of a target's table.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type NameOf<T extends Target> = { readonly registry: RegistryName; readonly resolver: ResolverName }[T]

/**
 * The bitmap with every role in `names` set.
 *
 * **Details**
 *
 * Without a target, only the names both tables share are accepted. Fails with `InputError` (`InvalidRoles`) for a
 * name the target's table does not define, such as a resolver role on a registry.
 *
 * **Example** (Building bitmaps)
 *
 * ```ts import.meta.vitest
 * import { Role } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.getOrThrow(Role.from(["setText", "setAddr"], "resolver")) // => 17n
 * Result.getOrThrow(Role.from(["upgrade"])) === Role.resolver.upgrade // => true
 * Result.isFailure(Role.from(["setAddr"] as never, "registry")) // => true
 * ```
 *
 * @see fromUnsafe
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const from: {
  <const T extends Target>(names: ReadonlyArray<NameOf<T>>, target: T): Result.Result<bigint, InputError.InputError>
  (names: ReadonlyArray<SharedName>): Result.Result<bigint, InputError.InputError>
} = (names: ReadonlyArray<string>, target?: Target): Result.Result<bigint, InputError.InputError> =>
  table.bitmapOf(names, target)

/**
 * The bitmap with every role in `names` set, throwing for a name the target's table does not define.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidRoles`) for an unknown name, or a name of the other table.
 *
 * **Example** (A resolver bitmap)
 *
 * ```ts import.meta.vitest
 * import { Role } from "@ensforge/sdk"
 *
 * Role.fromUnsafe(["setText", "setTextAdmin"], "resolver") === (Role.resolver.setText | Role.resolver.setTextAdmin) // => true
 * ```
 *
 * @see from
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromUnsafe: {
  <const T extends Target>(names: ReadonlyArray<NameOf<T>>, target: T): bigint
  (names: ReadonlyArray<SharedName>): bigint
} = (names: ReadonlyArray<string>, target?: Target): bigint => Result.getOrThrow(table.bitmapOf(names, target))

/**
 * Checks whether a bitmap holds every role in `names`.
 *
 * **Details**
 *
 * A name the target's table does not define is never held.
 *
 * **Example** (Checking roles)
 *
 * ```ts import.meta.vitest
 * import { Role } from "@ensforge/sdk"
 * import { pipe } from "effect"
 *
 * const bitmap = Role.resolver.setText | Role.resolver.setAddr
 *
 * Role.has(bitmap, "setText", "resolver") // => true
 * Role.has(bitmap, ["setText", "setData"], "resolver") // => false
 * pipe(bitmap, Role.has("setAddr", "resolver")) // => true
 * ```
 *
 * @stability stable
 * @category predicates
 * @since 1.3.0
 */
export const has: {
  <const T extends Target>(names: NameOf<T> | ReadonlyArray<NameOf<T>>, target: T): (self: bigint) => boolean
  <const T extends Target>(self: bigint, names: NameOf<T> | ReadonlyArray<NameOf<T>>, target: T): boolean
} = dual(3, table.holds)

/**
 * The names of the roles a bitmap holds, in the order of the target's table.
 *
 * **Details**
 *
 * Bits the table does not define are left out.
 *
 * **Example** (Listing roles)
 *
 * ```ts import.meta.vitest
 * import { Role } from "@ensforge/sdk"
 *
 * Role.toNames(Role.resolver.setText | Role.resolver.setAddr, "resolver") // => ["setAddr", "setText"]
 * Role.toNames(Role.resolver.setAddr, "registry") // => ["registrar"]
 * ```
 *
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const toNames = <const T extends Target>(bitmap: bigint, target: T): ReadonlyArray<NameOf<T>> =>
  table.namesOf(bitmap, target)

/**
 * The names of the roles that have an admin role: every role but `wasReserved`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Administered = { readonly [N in Name]: `${N}Admin` extends Name ? N : never }[Name]

/**
 * The admin role of a role: the role that grants and revokes it, 128 bits above it.
 *
 * **Example** (A role with its admin)
 *
 * ```ts import.meta.vitest
 * import { Role } from "@ensforge/sdk"
 *
 * Role.admin("setText") // => "setTextAdmin"
 * Role.fromUnsafe([Role.admin("setText")], "resolver") === Role.resolver.setText << BigInt(128) // => true
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const admin = <const N extends Administered>(name: N): `${N}Admin` => `${name}Admin`

/**
 * Where roles are read or changed: a name's registry roles, or the root roles of a registry or PermissionedResolver.
 *
 * **Details**
 *
 * - `target: "registry"` with `name`: the roles on the name's token in the ENSv2 registry that holds it.
 * - `root: true`: the contract's root roles, which apply to every name it holds or serves. With `name`, the contract
 *   is the name's registry or resolver.
 * - `contract`: an explicit registry or PermissionedResolver. It must report its kind (ERC-165) as `target` says.
 * - A PermissionedResolver's roles per record go through `Permission.setRecordAccess`; here they are root-only.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Scope<T extends Target = Target> {
  readonly target: T
  readonly name?: string | undefined
  readonly contract?: Address | undefined
  readonly root?: boolean | undefined
}

/**
 * The roles an account holds in a scope.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Assignment<T extends Target = Target> {
  readonly contract: Address
  /** The EAC resource: the name's, or `0n` for the root. */
  readonly resource: bigint
  /** Every role the account holds there: on the resource and at the root. */
  readonly roles: bigint
  /** The roles it holds at the root, which apply to every resource. */
  readonly rootRoles: bigint
  /** The names of its regular roles. */
  readonly names: ReadonlyArray<NameOf<T>>
  /** The names of its admin roles. */
  readonly admin: ReadonlyArray<NameOf<T>>
}

/**
 * Types of `Role.get`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace get {
  /**
   * What `Role.get` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters<T extends Target = Target> = Ensforge.Ensforge.BlockOptions & Scope<T> & {
    /** The account whose roles are read. */
    readonly account: Address
  }

  /**
   * What `Role.get` fails with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | InputError.InputError
    | NameError.NameError
    | ResolverError.ResolverError
    | ConfigError.ConfigError
    | ChainError.ChainError
}

/**
 * Reads the roles an account holds on a name's token, or at a registry's or PermissionedResolver's root.
 *
 * **Details**
 *
 * - A name's roles include the account's root roles, which apply to every name in the registry.
 * - An account an owner approved for all its names (`setApprovalForAll`) holds the owner's roles on its names too.
 * - An expired name's token roles are gone: they read as none.
 * - The names are typed by `target`: registry names for a registry, resolver names for a resolver.
 *
 * **Example** (Who may set a name's resolver)
 *
 * ```ts
 * import { Ensforge, Role } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const held = await Role.get(ens, { account: "0xA11ce…", target: "registry", name: "alice.eth" })
 * console.log(held.names.includes("setResolver"))
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = <const T extends Target>(
  ens: Ensforge.Ensforge,
  options: get.Parameters<T> & { readonly signal?: AbortSignal | undefined }
): Promise<Assignment<T>> => run(reads.get(ens, options), options)

/**
 * Types of `Role.grant`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace grant {
  /**
   * What `Role.grant` grants.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Options<T extends Target = Target> = Scope<T> & {
    /** The account that gets the roles. */
    readonly grantee: Address
    /** Names of the target's table, or a bitmap. */
    readonly roles: ReadonlyArray<NameOf<T>> | bigint
  }

  /**
   * What planning `Role.grant` fails with.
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
 * Grants roles on a name's token, or at a registry's or PermissionedResolver's root.
 *
 * **Details**
 *
 * - Role names are read from the target's table only: `["setAddr"]` on a registry fails with `InputError`
 *   (`InvalidRoles`), since registry and resolver roles share bits. A bitmap must fit a `uint256`.
 * - An explicit `contract`, and a name's resolver, must report their kind (ERC-165): else `InputError`
 *   (`InvalidAddress`) or `ResolverError` (`ResolverProfileUnsupported`).
 * - Root roles use `grantRootRoles`, which regenerates no token.
 * - Fails before signing when the sender lacks the admin roles (`AuthorizationError` `CannotGrantRoles`), when a role
 *   already has 15 holders (`InvalidRoles`), and for the zero address.
 * - The plan warns `TOKEN_ID_REGENERATED` when the grant gives the name's token a new id.
 *
 * **Gotchas**
 *
 * - Root roles of a PermissionedResolver cover every name on the resolver (KL-27).
 * - `renew` on a name renews nothing on a registry that checks it at its root (contracts-v2 v2.0.2): granting `renew`
 *   or `renewAdmin` on a name there fails with `InvalidRoles`. Grant it with `root: true`. Registries created on an
 *   earlier UserRegistry implementation still accept it on the name. `.eth` owners cannot delegate renewal (KL-26).
 * - Admin roles are never granted on a name's token, only at the root.
 *
 * **Example** (Letting a collaborator set the resolver)
 *
 * ```ts import.meta.vitest
 * import { Role, Write } from "@ensforge/sdk"
 *
 * const write = Role.grant({
 *   target: "registry",
 *   name: "alice.eth",
 *   grantee: "0x000000000000000000000000000000000000b0b0",
 *   roles: ["setResolver"]
 * })
 *
 * write.operation // => "Role.grant"
 * Write.isWrite(write) // => true
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const grant = <const T extends Target>(options: grant.Options<T>): Write.Write<void, grant.ErrorType> =>
  writes.lazy(
    "Role.grant",
    options,
    () => import("./internal/role/plans.ts").then((planner) => planner.grant(options))
  ) as Write.Write<void, grant.ErrorType>

/**
 * Types of `Role.revoke`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace revoke {
  /**
   * What `Role.revoke` revokes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Options<T extends Target = Target> = Scope<T> & {
    /** The account that loses the roles. */
    readonly holder: Address
    /** Names of the target's table, or a bitmap. */
    readonly roles: ReadonlyArray<NameOf<T>> | bigint
    /** Revoke `canTransferAdmin` from the name's holder, which freezes the name until it expires. */
    readonly allowIrreversible?: boolean | undefined
  }

  /**
   * What planning `Role.revoke` fails with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType = grant.ErrorType
}

/**
 * Revokes roles on a name's token, or at a registry's or PermissionedResolver's root.
 *
 * **Details**
 *
 * - The same checks as `Role.grant`. The sender needs the admin role of each role it revokes.
 * - Revoking `canTransferAdmin` from the name's holder fails with `InputError` (`InvalidRoles`) unless
 *   `allowIrreversible`: the registry refuses every transfer without it, and admin roles are never granted on a token
 *   again.
 * - The plan warns `ROLE_ADMIN_LOCKOUT` when the holder is the last one of an admin role there and no root holder has
 *   it, and `TOKEN_ID_REGENERATED` when the revoke gives the name's token a new id.
 *
 * **Gotchas**
 *
 * - Revoking an admin role is irreversible on a name's token.
 * - An operator acts with the owner's roles: revoking roles from it does not take those away. At the root of a
 *   migrated locked name's registry it holds nothing else, so the write fails with `InputError` (`InvalidRoles`).
 *
 * **Example** (Revoking a role safely)
 *
 * ```ts
 * import { Ensforge, Role, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * const plan = await Write.prepare(ens, Role.revoke({ target: "registry", name: "alice.eth", holder: "0xB0b…", roles: ["setResolver"] }))
 * if (plan.warnings.length === 0) await Write.send(ens, plan)
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const revoke = <const T extends Target>(options: revoke.Options<T>): Write.Write<void, revoke.ErrorType> =>
  writes.lazy(
    "Role.revoke",
    options,
    () => import("./internal/role/plans.ts").then((planner) => planner.revoke(options))
  ) as Write.Write<void, revoke.ErrorType>
