import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Result from "effect/Result"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as MigrationError from "../../MigrationError.ts"
import type * as Plan from "../../Plan.ts"
import { packByGas } from "./gas.ts"
import type { Part, StepKind } from "./model.ts"

const descriptions: Record<StepKind, string> = {
  delegate: "Let the route copy records to PublicResolverV2",
  setup: "Create resolvers and registries",
  subnames: "Recreate subnames",
  records: "Copy records",
  migrate: "Migrate names",
  "wrapped-subnames": "Recreate subnames in WrapperRegistries",
  "records-after": "Copy records to PublicResolverV2",
  undelegate: "Revoke the route's record access",
  manager: "Restore ENSv1 managers"
}

// The steps of one kind, split by gas into `<id>`, `<id>-2`, `<id>-3`, …. A step is sent by the signer when any of its
// parts must be.
const packed = (id: string, kind: StepKind, parts: ReadonlyArray<Part>): ReadonlyArray<Plan.Step> => {
  const signer = Arr.some(parts, (part) => part.from === "signer")

  return Arr.map(packByGas(Arr.flatMap(parts, (part) => part.calls)), (pack, index) => ({
    id: index === 0 ? id : `${id}-${index + 1}`,
    description: descriptions[kind],
    calls: pack.calls,
    gas: pack.gas,
    ...(signer ? { from: "signer" as const } : {})
  }))
}

/**
 * The steps of a migration, from every planner's parts, and the warnings their order calls for.
 *
 * **Details**
 *
 * - Order: `delegate` (signer), `setup`, `subnames`, `records`, then per depth group the transfers (`migrate`,
 *   `migrate-children-N`) each followed by the registrations in the WrapperRegistries they create
 *   (`wrapped-subnames`, `wrapped-subnames-children-N`), then `records-after`, `undelegate` (signer) and `manager`.
 *   Parents move before their locked children, which migrate into the WrapperRegistry their parent gets.
 * - Each kind is packed by gas into steps of at most 15M (`<id>-2`, `<id>-3`, …), with `Plan.Step.gas` set (M23).
 * - Without a route, every step after the first transfer is its own transaction: `NOT_ATOMIC` (L27), and
 *   `RECORDS_AFTER_MIGRATION` when records are copied after it (H12).
 * - Nothing to send fails with `MigrationError` (`AlreadyMigrated`) for the first name.
 *
 * @internal
 */
export const assembleSteps = (
  parts: ReadonlyArray<Part>,
  options: { readonly names: ReadonlyArray<string>; readonly routed: boolean; readonly context: EnsforgeError.Context }
): Result.Result<
  { readonly steps: ReadonlyArray<Plan.Step>; readonly warnings: ReadonlyArray<Plan.Warning> },
  MigrationError.MigrationError
> => {
  const of = (kind: StepKind) => Arr.filter(parts, (part) => part.kind === kind)
  const moving = Arr.filter(parts, (part) => part.kind === "migrate" || part.kind === "wrapped-subnames")
  // A depth's group is the number of shallower depths that move a name, so a plan of locked children alone starts at
  // `migrate`, and a resumed parent's registrations go with the first group.
  const moved = Arr.dedupe(Arr.map(of("migrate"), (part) => part.depth))
  const groupOf = (depth: number) => Arr.filter(moved, (shallower) => shallower < depth).length
  const groups = Arr.sort(Arr.dedupe(Arr.map(moving, (part) => groupOf(part.depth))), Order.Number)
  const transfers = Arr.flatMap(groups, (index) => {
    const atDepth = Arr.filter(moving, (part) => groupOf(part.depth) === index)

    return [
      ...packed(
        index === 0 ? "migrate" : `migrate-children-${index}`,
        "migrate",
        Arr.filter(atDepth, (part) => part.kind === "migrate")
      ),
      ...packed(
        index === 0 ? "wrapped-subnames" : `wrapped-subnames-children-${index}`,
        "wrapped-subnames",
        Arr.filter(atDepth, (part) => part.kind === "wrapped-subnames")
      )
    ]
  })
  const before = Arr.flatMap(
    ["delegate", "setup", "subnames", "records"] as const,
    (kind) => packed(kind, kind, of(kind))
  )
  const after = Arr.flatMap(
    ["records-after", "undelegate", "manager"] as const,
    (kind) => packed(kind, kind, of(kind))
  )
  const steps = [...before, ...transfers, ...after]

  const [first] = options.names
  if (steps.length === 0) {
    return Result.fail(
      new MigrationError.MigrationError({
        reason: new MigrationError.AlreadyMigrated({
          name: first ?? "",
          detail: "every name is on ENSv2, with nothing left to finish"
        }),
        ...options.context,
        ensName: first
      })
    )
  }

  // A stop between the transfer and a later step leaves the names migrated with their subnames, records or managers
  // missing, until the migration resumes.
  const firstTransfer = Arr.findFirstIndex(steps, (step) => step.id.startsWith("migrate"))
  const afterTransfer = Option.isSome(firstTransfer) && firstTransfer.value < steps.length - 1
  const warnings: ReadonlyArray<Plan.Warning> = options.routed ? [] : [
    ...(afterTransfer
      ? [{
        code: "NOT_ATOMIC" as const,
        message: "Steps after the irreversible transfer are separate transactions. Send with `mode: \"batch\"` or "
          + "through a route to make them one, or finish an interrupted migration with `Write.resume` or "
          + "`resume: true`."
      }]
      : []),
    ...(of("records-after").length > 0
      ? [{
        code: "RECORDS_AFTER_MIGRATION" as const,
        message: "Records are copied to PublicResolverV2 after the irreversible transfer; send with "
          + "`mode: \"batch\"` to make both one transaction."
      }]
      : [])
  ]

  return Result.succeed({ steps, warnings })
}
