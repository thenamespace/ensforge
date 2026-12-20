/**
 * The roles of ENSv2 registries and PermissionedResolvers: their tables, bitmaps built from and read as role names,
 * the roles an account holds, and the writes that grant and revoke them. The pure helpers and the writes are the same
 * values as the Promise API.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import * as reads from "../internal/role/get.ts"
import * as Root from "../Role.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * The registry roles of contracts-v2 v2.0.2, as bitmaps; see `Role.registry` in the Promise API.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const registry: typeof Root.registry = Root.registry

/**
 * The PermissionedResolver roles of contracts-v2 v2.0.2, as bitmaps; see `Role.resolver` in the Promise API.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const resolver: typeof Root.resolver = Root.resolver

/**
 * Every role and every admin role; see `Role.all` in the Promise API.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const all: typeof Root.all = Root.all

/**
 * The bitmap with every role in `names` set; see `Role.from` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const from: typeof Root.from = Root.from

/**
 * The bitmap with every role in `names` set, throwing for an unknown name; see `Role.fromUnsafe` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromUnsafe: typeof Root.fromUnsafe = Root.fromUnsafe

/**
 * The admin role of a role; see `Role.admin` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const admin: typeof Root.admin = Root.admin

/**
 * Checks whether a bitmap holds every role in `names`; see `Role.has` in the Promise API.
 *
 * @stability stable
 * @category predicates
 * @since 1.3.0
 */
export const has: typeof Root.has = Root.has

/**
 * The names of the roles a bitmap holds; see `Role.toNames` in the Promise API.
 *
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const toNames: typeof Root.toNames = Root.toNames

/**
 * The name of a registry role.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RegistryName = Root.RegistryName

/**
 * The name of a PermissionedResolver role.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ResolverName = Root.ResolverName

/**
 * The name of a registry or resolver role.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Name = Root.Name

/**
 * The names both tables define, with the same bit in each.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type SharedName = Root.SharedName

/**
 * The contract a role bitmap belongs to.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Target = Root.Target

/**
 * The names of the roles that have an admin role.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Administered = Root.Administered

/**
 * The role names of a target's table.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type NameOf<T extends Target> = Root.NameOf<T>

/**
 * Where roles are read or changed; see `Role.Scope` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Scope<T extends Target = Target> = Root.Scope<T>

/**
 * The roles an account holds in a scope.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Assignment<T extends Target = Target> = Root.Assignment<T>

/**
 * Reads the roles an account holds on a name's token, or at a registry's or PermissionedResolver's root; see
 * `Role.get` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = <const T extends Root.Target>(
  options: Root.get.Parameters<T>
): Effect.Effect<Root.Assignment<T>, Root.get.ErrorType, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.get(ens, options)) as Effect.Effect<
    Root.Assignment<T>,
    Root.get.ErrorType,
    Ensforge
  >

/**
 * Grants roles on a name's token, or at a registry's or PermissionedResolver's root; see `Role.grant` in the Promise
 * API. The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const grant: typeof Root.grant = Root.grant

/**
 * Revokes roles on a name's token, or at a registry's or PermissionedResolver's root; see `Role.revoke` in the Promise
 * API. The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const revoke: typeof Root.revoke = Root.revoke
