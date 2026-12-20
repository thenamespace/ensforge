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
import * as Arr from "effect/Array"
import { dual } from "effect/Function"
import * as Option from "effect/Option"
import * as Result from "effect/Result"

import * as InputError from "./InputError.ts"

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

const tables: { readonly [T in Target]: Readonly<Record<NameOf<T>, bigint>> } = { registry, resolver }

// Shared names have the same bits in both tables, so the resolver table answers for them.
const bitOf = (name: string, target: Target | undefined): bigint | undefined => {
  if (target !== undefined) return Reflect.get(tables[target], name)

  return Reflect.get(tables.registry, name) === Reflect.get(tables.resolver, name)
    ? Reflect.get(tables.resolver, name)
    : undefined
}

const bitmapOf = (
  names: ReadonlyArray<string>,
  target: Target | undefined
): Result.Result<bigint, InputError.InputError> => {
  const unknown = Arr.findFirst(names, (name) => bitOf(name, target) === undefined)
  if (Option.isSome(unknown)) {
    return Result.fail(
      new InputError.InputError({
        reason: new InputError.InvalidRoles({
          input: unknown.value,
          detail: target === undefined ? "name a target for roles one table defines" : `it is not a ${target} role`
        })
      })
    )
  }

  return Result.succeed(Arr.reduce(names, BigInt(0), (bitmap, name) => bitmap | (bitOf(name, target) ?? BigInt(0))))
}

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
  bitmapOf(names, target)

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
} = (names: ReadonlyArray<string>, target?: Target): bigint => Result.getOrThrow(bitmapOf(names, target))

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
} = dual(
  3,
  (self: bigint, names: string | ReadonlyArray<string>, target: Target): boolean =>
    Arr.every(typeof names === "string" ? [names] : names, (name) => {
      const bit = bitOf(name, target)

      return bit !== undefined && (self & bit) === bit
    })
)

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
export const toNames = <const T extends Target>(bitmap: bigint, target: T): ReadonlyArray<NameOf<T>> => {
  const table: Readonly<Record<string, bigint>> = tables[target]

  return Arr.filterMap(Object.entries(table), ([name, bit]) =>
    // The entries of `tables[target]` are the target's role names.
    (bitmap & bit) === bit ? Result.succeed(name as NameOf<T>) : Result.failVoid)
}
