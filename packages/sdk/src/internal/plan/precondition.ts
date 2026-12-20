import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, encodeAbiParameters, encodeFunctionData, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import { fromViem, isRevert } from "../errors/fromViem.ts"
import { call } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * The precondition that `label`'s subregistry in the ENSv2 `registry` is still `subregistry` (`null` for none), as
 * read when planning. A step that attaches a subregistry would otherwise overwrite one attached in between (M20).
 *
 * @internal
 */
export const subregistryUnchanged = (
  registry: Address,
  label: string,
  subregistry: Address | null
): Plan.Precondition => ({
  description: subregistry === null
    ? `\`${label}\` had no subregistry in ${registry} when the plan was prepared; it has one now`
    : `the subregistry of \`${label}\` in ${registry} changed from ${subregistry} since the plan was prepared`,
  to: registry,
  data: encodeFunctionData({ abi: Abis.v2.permissionedRegistry, functionName: "getSubregistry", args: [label] }),
  result: encodeAbiParameters([{ type: "address" }], [subregistry ?? zeroAddress])
})

/**
 * Fails with `PlanStale` unless every precondition of `steps` still reads as planned, on `reader`'s chain. A read
 * that now reverts changed too; other read failures fail as they are.
 *
 * @internal
 */
export const checkPreconditions = (
  reader: Reader,
  steps: ReadonlyArray<Plan.Step>,
  context: EnsforgeError.Context
): Effect.Effect<void, EnsforgeError.EnsforgeError> =>
  Effect.forEach(
    Arr.flatMap(steps, (step) => Arr.map(step.preconditions ?? [], (precondition) => ({ step, precondition }))),
    ({ step, precondition }) =>
      call(reader, { to: precondition.to, data: precondition.data, ccipRead: false }).pipe(
        Effect.map((result) => result?.toLowerCase() === precondition.result.toLowerCase()),
        Effect.catchIf((failure) => isRevert(failure.cause), () => Effect.succeed(false)),
        Effect.mapError((failure) =>
          fromViem(failure.cause, { ...context, contract: precondition.to, functionName: "eth_call" })
        ),
        Effect.flatMap((holds) =>
          holds
            ? Effect.void
            : Effect.fail(
              new PlanError.PlanError({
                reason: new PlanError.PlanStale({ detail: precondition.description }),
                ...context,
                step: step.id,
                contract: precondition.to
              })
            )
        )
      ),
    { discard: true }
  )
