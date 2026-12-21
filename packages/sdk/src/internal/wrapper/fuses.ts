import * as Fuses from "@ensforge/contracts/Fuses"
import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"

// The fuse helpers `Wrapper` exports live here, so planners use them without importing `Wrapper.ts`, which loads them.

/**
 * The single fuses of the NameWrapper, as bits.
 *
 * @internal
 */
export const table = {
  cannotUnwrap: Fuses.nameWrapper.cannotUnwrap,
  cannotBurnFuses: Fuses.nameWrapper.cannotBurnFuses,
  cannotTransfer: Fuses.nameWrapper.cannotTransfer,
  cannotSetResolver: Fuses.nameWrapper.cannotSetResolver,
  cannotSetTtl: Fuses.nameWrapper.cannotSetTtl,
  cannotCreateSubdomain: Fuses.nameWrapper.cannotCreateSubdomain,
  cannotApprove: Fuses.nameWrapper.cannotApprove,
  parentCannotControl: Fuses.nameWrapper.parentCannotControl,
  isDotEth: Fuses.nameWrapper.isDotEth,
  canExtendExpiry: Fuses.nameWrapper.canExtendExpiry
} as const

/**
 * The name of a NameWrapper fuse.
 *
 * @internal
 */
export type Fuse = keyof typeof table

const isFuse = (name: string): name is Fuse => Object.hasOwn(table, name)

/**
 * Every bit the fuse table names.
 *
 * @internal
 */
export const knownFuses: number = Arr.reduce(Object.values(table), 0, (mask, bit) => mask | bit)

/**
 * The fuses a name's owner burns: the low 16 bits. The parent burns the bits above (`setChildFuses`).
 *
 * @internal
 */
export const ownerControlled = 0xffff

/** @internal */
export const encode = (names: ReadonlyArray<Fuse>): Result.Result<number, InputError.InputError> => {
  const unknown = Arr.findFirst(names, (name) => !isFuse(name))
  if (Option.isSome(unknown)) {
    return Result.fail(new InputError.InputError({ reason: new InputError.InvalidFuses({ input: unknown.value }) }))
  }

  return Result.succeed(Arr.reduce(names, 0, (mask, name) => mask | table[name]))
}

/** @internal */
export const has = (self: number, names: Fuse | ReadonlyArray<Fuse>): boolean =>
  Arr.every(typeof names === "string" ? [names] : names, (name) => isFuse(name) && (self & table[name]) === table[name])

/** @internal */
export const decode = (mask: number): ReadonlyArray<Fuse> =>
  Arr.filter(Object.keys(table), (name): name is Fuse => isFuse(name) && (mask & table[name]) === table[name])

const invalid = (names: ReadonlyArray<Fuse>, detail: string, context: EnsforgeError.Context) =>
  new InputError.InputError({ reason: new InputError.InvalidFuses({ input: names, detail }), ...context })

/**
 * The mask of `names`, checked against the NameWrapper's burn rules (`_checkFusesAreSettable`, `_canFusesBeBurned`)
 * given the fuses `burned` already: no one burns `isDotEth`; an owner burns only owner-controlled fuses; and once any
 * owner-controlled fuse is burned the name needs both `parentCannotControl` and `cannotUnwrap`.
 *
 * @internal
 */
export const burnableMask = (
  names: ReadonlyArray<Fuse>,
  burned: number,
  by: "owner" | "parent",
  context: EnsforgeError.Context
): Result.Result<number, InputError.InputError> =>
  Result.flatMap(
    Result.mapError(encode(names), (error) => new InputError.InputError({ reason: error.reason, ...context })),
    (mask) => {
      if ((mask & table.isDotEth) !== 0) {
        return Result.fail(invalid(names, "the NameWrapper sets isDotEth itself", context))
      }
      if (by === "owner" && (mask & ~ownerControlled) !== 0) {
        return Result.fail(
          invalid(
            names,
            "only the parent burns parentCannotControl and canExtendExpiry, with Wrapper.setChildFuses",
            context
          )
        )
      }

      const after = mask | burned
      if ((after & ownerControlled) === 0) return Result.succeed(mask)
      if ((after & table.parentCannotControl) === 0) {
        return Result.fail(
          invalid(names, "owner-controlled fuses need parentCannotControl, which the parent burns first", context)
        )
      }
      if ((after & table.cannotUnwrap) === 0) {
        return Result.fail(invalid(names, "the other owner-controlled fuses need cannotUnwrap burned too", context))
      }

      return Result.succeed(mask)
    }
  )

/**
 * Fails unless the parent may burn `mask` on a child: the NameWrapper burns parent-controlled fuses only under a parent
 * that burned `cannotUnwrap` (`_checkParentFuses`).
 *
 * @internal
 */
export const requireLockedParent = (
  names: ReadonlyArray<Fuse>,
  mask: number,
  parentFuses: number,
  context: EnsforgeError.Context
): Result.Result<void, InputError.InputError> =>
  (mask & Fuses.nameWrapper.parentControlled) === 0 || (parentFuses & table.cannotUnwrap) !== 0
    ? Result.succeed(undefined)
    : Result.fail(
      invalid(
        names,
        "parentCannotControl and canExtendExpiry need cannotUnwrap burned on the parent: burn it with Wrapper.setFuses",
        context
      )
    )
