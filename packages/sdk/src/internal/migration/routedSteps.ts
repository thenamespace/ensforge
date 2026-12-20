import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, type Hex, isAddressEqual } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as MigrationError from "../../MigrationError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import { recordCalls } from "../records/write/calls.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Context, Contribution, Inspection, Part } from "./model.ts"
import { recordWrites } from "./recordCopy.ts"

/**
 * `PublicResolverV2.approve`: lets `delegate` write `node`'s records for the signer. Approvals are keyed by the
 * approving account, so the signer gives one before the name is theirs on ENSv2.
 *
 * @internal
 */
export const delegateCall = (resolver: Address, node: Hex, delegate: Address, approved: boolean): Plan.Call => ({
  to: resolver,
  data: encodeFunctionData({ abi: Abis.v2.publicResolver, functionName: "approve", args: [node, delegate, approved] }),
  value: BigInt(0)
})

/**
 * H12: the records a locked `cannotSetResolver` name takes to PublicResolverV2, which the controller gives it empty.
 * Only the name's new owner (or its delegate) writes there, so the copy follows the irreversible transfer
 * (`records-after`). Through a route the signer approves the route's account first (`delegate`) and revokes it after
 * (`undelegate`). For another owner nobody in the plan can write them: the name is refused with
 * `records-not-replayable`, or with `allowEmptyResolver` migrates without them (`RECORDS_NOT_COPIED`).
 *
 * @internal
 */
export const publicResolverCopy = Effect.fnUntraced(function*(
  context: Context,
  inspection: Inspection,
  options: {
    readonly resolver: Address
    readonly owner: Address
    readonly records: Records.Changes | undefined
    /** The route's account already holds the delegation, from an interrupted run. */
    readonly delegated: boolean
  }
): Effect.fn.Return<Pick<Contribution, "parts" | "warnings">, EnsforgeError.EnsforgeError> {
  const { reader, signer, sender } = context
  const { name } = inspection.status
  if (options.records === undefined) return { parts: [], warnings: [] }

  if (!isAddressEqual(options.owner, signer)) {
    if (context.options.allowEmptyResolver !== true) {
      return yield* new MigrationError.MigrationError({
        reason: new MigrationError.NotEligible({
          name,
          blockers: ["records-not-replayable"],
          detail: "it goes to another owner, so nobody in this plan can write its records on PublicResolverV2; "
            + "migrate it to yourself, or pass `allowEmptyResolver`"
        }),
        ...reader.context,
        ensName: name
      })
    }

    return {
      parts: [],
      warnings: [{
        code: "RECORDS_NOT_COPIED",
        message: `${name} gets an empty PublicResolverV2; its new owner writes the records there after migrating.`
      }]
    }
  }

  const setters = yield* recordCalls(inspection.parts, options.records, { keying: "node" }, reader.context)
  const part = (kind: Part["kind"], calls: ReadonlyArray<Plan.Call>, from?: "signer"): Part => ({
    kind,
    name,
    depth: inspection.depth,
    calls,
    ...(from === undefined ? {} : { from })
  })
  const parts: Array<Part> = [part("records-after", recordWrites(options.resolver, setters))]
  if (context.routed) {
    if (!options.delegated) {
      parts.unshift(part("delegate", [delegateCall(options.resolver, inspection.node, sender, true)], "signer"))
    }
    parts.push(part("undelegate", [delegateCall(options.resolver, inspection.node, sender, false)], "signer"))
  }

  return { parts, warnings: [] }
})

/**
 * Whether the route's account may write `node`'s records on PublicResolverV2 for `owner` already.
 *
 * @internal
 */
export const isDelegated = (
  context: Context,
  resolver: Address,
  owner: Address,
  node: Hex
): Effect.Effect<boolean, EnsforgeError.EnsforgeError> =>
  context.routed
    ? readContract(context.reader, {
      address: resolver,
      abi: Abis.v2.publicResolver,
      functionName: "isApprovedFor",
      args: [owner, node, context.sender]
    })
    : Effect.succeed(false)
