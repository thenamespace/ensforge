import * as Roles from "@ensforge/contracts/Roles"
import { maxUint64 } from "viem"

import type * as Migration from "../../Migration.ts"
import type * as Name from "../../Name.ts"
import { has } from "../wrapper/fuses.ts"

/**
 * `LibMigration.isLocked`: `cannotUnwrap` is burned. The NameWrapper requires `parentCannotControl` before it, so it is
 * enough on its own.
 *
 * @internal
 */
export const isLocked = (fuses: number): boolean => has(fuses, "cannotUnwrap")

/**
 * `LibMigration.isEmancipatedChild` (contracts-v2 v2.0.2, b3f3a9c): `parentCannotControl` is burned on a name that is
 * not a `.eth` second-level name. Such a child migrates on its own, from its fuses alone.
 *
 * @internal
 */
export const isEmancipatedChild = (fuses: number): boolean =>
  has(fuses, "parentCannotControl") && !has(fuses, "isDotEth")

/**
 * The route of an ENSv1 `.eth` name or subname. A subname the migration controllers refuse (`NameNotLocked`) has none:
 * it is recreated through its parent, and blocked with `unlocked-child` on its own.
 *
 * @internal
 */
export const routeOf = (kind: Name.Kind, isEth2ld: boolean, fuses: number): Migration.Route | null => {
  if (isEth2ld) {
    if (kind === "v1-unwrapped") return "unwrapped"

    return isLocked(fuses) ? "wrapped-locked" : "wrapped-unlocked"
  }

  return kind === "v1-wrapped" && (isLocked(fuses) || isEmancipatedChild(fuses)) ? "locked-child" : null
}

/**
 * `LockedWrapperReceiver._tokenRoleBitmapFromFuses`: the roles a locked name's owner gets on its token.
 *
 * @internal
 */
export const lockedFuseRoles = (fuses: number): bigint => {
  const settable = has(fuses, "cannotSetResolver") ? BigInt(0) : Roles.registry.setResolver
  const administered = has(fuses, "cannotBurnFuses") ? settable : settable | (settable << BigInt(128))

  return has(fuses, "cannotTransfer") ? administered : administered | Roles.registry.canTransferAdmin
}

/**
 * The roles a name's owner gets on its ENSv2 token: from its fuses when locked, else the registration roles, which a
 * detached (emancipated, not locked) child gets too (H11).
 *
 * @internal
 */
export const ownerRoles = (route: Migration.Route, fuses: number): bigint =>
  (route === "wrapped-locked" || route === "locked-child") && isLocked(fuses)
    ? lockedFuseRoles(fuses)
    : Roles.registryBitmaps.registration

/**
 * The ENSv2 expiry a locked child gets: its NameWrapper expiry, or `uint64.max` when it may extend its own expiry
 * (`canExtendExpiry`), as `LockedWrapperReceiver._migrateWrapped` sets it.
 *
 * @internal
 */
export const childExpiry = (fuses: number, wrapperExpiry: bigint): bigint =>
  has(fuses, "canExtendExpiry") ? maxUint64 : wrapperExpiry
