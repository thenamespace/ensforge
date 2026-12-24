import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, isAddressEqual } from "viem"

import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import type { Reader } from "../rpc/reader.ts"

// Writes sent together are each planned against the chain as it is now, so a planner asks here what the writes before
// its own (`Reader.earlier`) change.

/**
 * The calls the earlier plans of the send make on the reader's chain, in order.
 *
 * @internal
 */
export const earlierCalls = (reader: Reader): ReadonlyArray<Plan.Call> =>
  Arr.flatMap(reader.earlier, (plan) => plan.chainId === reader.chainId ? plan.calls : [])

/**
 * The refusal of a write whose plan would miss what an earlier write of the same send changes. `detail` says what
 * changes and what to do instead.
 *
 * @internal
 */
export const staleBy = (reader: Reader, detail: string, contract?: Address): PlanError.PlanError =>
  new PlanError.PlanError({
    reason: new PlanError.PlanStale({ detail }),
    ...reader.context,
    ...(contract === undefined ? {} : { contract })
  })

/**
 * Whether an earlier plan of the send deploys `address`: it has no code to read until that plan lands.
 *
 * @internal
 */
export const deployedEarlier = (reader: Reader, address: Address): boolean =>
  Arr.some(
    reader.earlier,
    (plan) =>
      plan.chainId === reader.chainId &&
      Arr.some(plan.deploys, (deployment) => isAddressEqual(deployment.address, address))
  )

/**
 * Fails with `PlanStale` when an earlier plan of the send deploys `address`, for a write that has to read it.
 *
 * @internal
 */
export const requireLanded = (reader: Reader, address: Address): Effect.Effect<void, PlanError.PlanError> =>
  deployedEarlier(reader, address)
    ? Effect.fail(
      staleBy(
        reader,
        `an earlier write of the same send deploys ${address}, which this one has to read; send that one first`,
        address
      )
    )
    : Effect.void
