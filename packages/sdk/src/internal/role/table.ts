import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"

import * as InputError from "../../InputError.ts"
import type * as Role from "../../Role.ts"

const tables: { readonly [T in Role.Target]: Readonly<Record<Role.NameOf<T>, bigint>> } = {
  registry: Roles.registry,
  resolver: Roles.resolver
}

// Shared names have the same bits in both tables, so the resolver table answers for them.
const bitOf = (name: string, target: Role.Target | undefined): bigint | undefined => {
  if (target !== undefined) return Reflect.get(tables[target], name)

  return Reflect.get(tables.registry, name) === Reflect.get(tables.resolver, name)
    ? Reflect.get(tables.resolver, name)
    : undefined
}

/**
 * `Role.from`: the bitmap of `names` in `target`'s table, or in both when no target is given.
 *
 * @internal
 */
export const bitmapOf = (
  names: ReadonlyArray<string>,
  target: Role.Target | undefined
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
 * `Role.has`.
 *
 * @internal
 */
export const holds = (self: bigint, names: string | ReadonlyArray<string>, target: Role.Target): boolean =>
  Arr.every(typeof names === "string" ? [names] : names, (name) => {
    const bit = bitOf(name, target)

    return bit !== undefined && (self & bit) === bit
  })

/**
 * `Role.toNames`: the names of the roles `bitmap` holds, in the order of `target`'s table.
 *
 * @internal
 */
export const namesOf = <const T extends Role.Target>(bitmap: bigint, target: T): ReadonlyArray<Role.NameOf<T>> => {
  const table: Readonly<Record<string, bigint>> = tables[target]

  return Arr.filterMap(Object.entries(table), ([name, bit]) =>
    // The entries of `tables[target]` are the target's role names.
    (bitmap & bit) === bit ? Result.succeed(name as Role.NameOf<T>) : Result.failVoid)
}
