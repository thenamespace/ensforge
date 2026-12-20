import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Result from "effect/Result"
import { maxUint256 } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Role from "../../Role.ts"
import { bitmapOf } from "./table.ts"

/**
 * A roles option as a bitmap: names of `target`'s table, or a bitmap that fits the contracts' `uint256`. Registry and
 * resolver roles share bit positions, so a name is read only from the table of the contract it is for (H1).
 *
 * @internal
 */
export const roleBitmapOf = <const T extends Role.Target>(
  roles: ReadonlyArray<Role.NameOf<T>> | bigint,
  target: T,
  context: EnsforgeError.Context
): Result.Result<bigint, InputError.InputError> => {
  if (typeof roles !== "bigint") {
    return Result.mapError(
      bitmapOf(roles, target),
      (error) => new InputError.InputError({ reason: error.reason, ...context })
    )
  }
  if (roles < BigInt(0) || roles > maxUint256) {
    return Result.fail(
      new InputError.InputError({
        reason: new InputError.InvalidRoles({ input: roles, detail: "a role bitmap is a uint256" }),
        ...context
      })
    )
  }

  return Result.succeed(roles)
}

// Each role counts its holders in the four bits at its own position: one nybble per role, 64 in a uint256.
const nybbles = Arr.map(Arr.range(0, 63), (index) => BigInt(index * 4))

const countAt = (counts: bigint, shift: bigint): bigint => (counts >> shift) & BigInt(15)

/**
 * The roles of `roles` whose assignee count in `counts` (`getAssigneeCount`) is already 15, the most a role can have:
 * granting one to a new holder reverts `EACMaxAssignees`.
 *
 * @internal
 */
export const fullRoles = (roles: bigint, counts: bigint): bigint =>
  Arr.reduce(nybbles, BigInt(0), (full, shift) => {
    const bit = BigInt(1) << shift

    return (roles & bit) !== BigInt(0) && countAt(counts, shift) === BigInt(15) ? full | bit : full
  })

/**
 * The admin roles of `admins` whose last holder on the resource is the one losing them (`here` counts one holder) with
 * no holder at the root either (`root`), so nobody could grant or revoke them, or their roles, there again.
 *
 * @internal
 */
export const lastAdminRoles = (admins: bigint, here: bigint, root: bigint): bigint =>
  Arr.reduce(nybbles, BigInt(0), (last, shift) => {
    const bit = BigInt(1) << shift

    return (admins & bit) !== BigInt(0) && countAt(here, shift) === BigInt(1) && countAt(root, shift) === BigInt(0)
      ? last | bit
      : last
  })

/**
 * The roles of `roles` an account holding `held` (its roles on the resource and at the root) cannot grant there. A
 * regular role needs its admin role; an admin role needs itself. Where a registry grants regular roles only
 * (`regularOnly`), no admin role is grantable: on a name's token in every ENSv2 registry, and at a WrapperRegistry's
 * root.
 *
 * @internal
 */
export const ungrantable = (roles: bigint, held: bigint, regularOnly: boolean): bigint => {
  const admins = held & Roles.enhancedAccessControl.adminRoles
  const settable = regularOnly ? admins >> BigInt(128) : admins | (admins >> BigInt(128))

  return roles & ~settable
}

/**
 * The roles of `roles` an account holding `held` cannot revoke: a regular role needs its admin role, and an admin role
 * itself.
 *
 * @internal
 */
export const unrevokable = (roles: bigint, held: bigint): bigint => {
  const admins = held & Roles.enhancedAccessControl.adminRoles

  return roles & ~(admins | (admins >> BigInt(128)))
}
