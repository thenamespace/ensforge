import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Num from "effect/Number"
import * as Order from "effect/Order"
import type { Address } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Migration from "../../Migration.ts"
import * as MigrationError from "../../MigrationError.ts"
import { parts } from "../name/parts.ts"
import type { Reader } from "../rpc/reader.ts"
import { inspectMigration } from "./inspect.ts"
import type { Inspection } from "./model.ts"

const parentOf = (name: string): string => name.slice(name.indexOf(".") + 1)

/**
 * M26: parents before their children, so a locked child moves into the WrapperRegistry its parent's migration creates
 * earlier in the same plan. Names of one depth keep the order they were given in.
 *
 * @internal
 */
export const parentFirst: (inspections: ReadonlyArray<Inspection>) => Array<Inspection> = Arr.sort(
  Order.mapInput(Num.Order, (inspection: Inspection) => inspection.depth)
)

/**
 * Inspects every name to migrate, normalized and without repeats, parent first. With `migrateParents` it adds, round
 * by round, the ENSv1 parents of locked children that have not migrated yet.
 *
 * @internal
 */
export const inspectAll = Effect.fnUntraced(function*(
  reader: Reader,
  inputs: ReadonlyArray<Migration.NameInput>,
  options: {
    readonly account: Address | undefined
    readonly resolver?: Migration.ResolverChoice | undefined
    readonly migrateParents?: boolean | undefined
    readonly resume?: boolean | undefined
  }
): Effect.fn.Return<ReadonlyArray<Inspection>, EnsforgeError.EnsforgeError> {
  const given = yield* Effect.forEach(
    inputs,
    (input) => Effect.fromResult(parts(typeof input === "string" ? input : input.name, reader.context))
  )
  const inspect = (names: ReadonlyArray<string>) =>
    Effect.forEach(
      names,
      (name) => inspectMigration(reader, name, { account: options.account, resolver: options.resolver }),
      { concurrency: "unbounded" }
    )

  const inspections = [...(yield* inspect(Arr.dedupe(Arr.map(given, (part) => part.name))))]
  while (options.migrateParents === true) {
    const known = new Set(Arr.map(inspections, (inspection) => inspection.status.name))
    const missing = Arr.dedupe(
      Arr.filter(
        Arr.map(
          Arr.filter(inspections, (inspection) => inspection.status.blockers.includes("parent-not-migrated")),
          (inspection) => parentOf(inspection.status.name)
        ),
        (parent) => !known.has(parent)
      )
    )
    if (missing.length === 0) break

    inspections.push(...(yield* inspect(missing)))
  }

  return parentFirst(inspections)
})

/**
 * Fails with the first name that cannot migrate, unless an earlier step of the same plan clears its blocker: a renewal
 * clears `expired` (and `not-owner` on an expired name, whose token is checked only once renewed), and a parent
 * migrating in the plan clears `parent-not-migrated`. A migrated name passes only with `resume`.
 *
 * @internal
 */
export const requireEligible = (
  inspections: ReadonlyArray<Inspection>,
  options: { readonly resume?: boolean | undefined; readonly renewing?: boolean | undefined }
): Effect.Effect<void, MigrationError.MigrationError> => {
  const migrating = new Set(Arr.map(inspections, (inspection) => inspection.status.name))
  const fail = (name: string, reason: MigrationError.Reason) =>
    Effect.fail(new MigrationError.MigrationError({ reason, operation: "Migration.migrate", ensName: name }))

  for (const { status } of inspections) {
    if (status.status === "migrated" && options.resume === true) continue
    if (status.status === "migrated") {
      return fail(
        status.name,
        new MigrationError.AlreadyMigrated({
          name: status.name,
          detail: "pass `resume: true` to finish a migration that stopped after its transfer"
        })
      )
    }
    if (status.status === "not-required") {
      return fail(
        status.name,
        new MigrationError.NotEligible({ name: status.name, blockers: [], detail: "the name is not on ENSv1" })
      )
    }

    const expired = status.blockers.includes("expired")
    const blockers = Arr.filter(status.blockers, (blocker) =>
      !(blocker === "expired" && options.renewing === true)
      && !(blocker === "parent-not-migrated" && migrating.has(parentOf(status.name)))
      && !(blocker === "not-owner" && options.renewing === true && expired))
    if (blockers.length > 0) return fail(status.name, new MigrationError.NotEligible({ name: status.name, blockers }))
  }

  return Effect.void
}
