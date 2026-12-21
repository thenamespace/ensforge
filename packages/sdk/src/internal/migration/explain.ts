import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { hexToBigInt, isHex } from "viem"

import * as MigrationError from "../../MigrationError.ts"
import type * as Plan from "../../Plan.ts"
import { partsOf } from "../name/parts.ts"
import type { Explainer } from "../write/explain.ts"

// The controllers name a token, MigrationHelper a DNS-encoded parent; the plan's names say which name it is.
const touched = (plan: Plan.Plan, matches: (name: string) => boolean): string | undefined =>
  Option.getOrUndefined(Arr.findFirst(plan.touches?.names ?? [], matches))

/**
 * Explains a migration's reverts in migration's terms: a locked-only controller refusing a name that is not locked
 * (`MigrationError` `NotLocked`), and MigrationHelper refusing a child whose parent has not migrated (`NotEligible`
 * with `parent-not-migrated`). The revert map explains the rest, such as `NameIsLocked` and `WrappedOwnerMismatch`.
 *
 * @internal
 */
export const explainer: Explainer<MigrationError.MigrationError> = ({ context, plan, revert }) => {
  const [argument] = revert.args ?? []
  const parent = revert.errorName === "ParentNotMigrated" && isHex(argument)
    ? touched(plan, (name) => partsOf(name).dns === argument)
    : undefined
  const name = revert.errorName === "NameNotLocked"
    ? touched(plan, (name) => hexToBigInt(partsOf(name).node) === argument)
    : parent === undefined
    ? undefined
    : touched(plan, (name) => name.endsWith(`.${parent}`)) ?? parent
  if (name === undefined) return Effect.succeedNone

  return Effect.succeedSome(
    new MigrationError.MigrationError({
      reason: revert.errorName === "NameNotLocked"
        ? new MigrationError.NotLocked({ name, detail: "the locked migration controller refused it" })
        : new MigrationError.NotEligible({ name, blockers: ["parent-not-migrated"] }),
      ...context,
      ensName: name
    })
  )
}
