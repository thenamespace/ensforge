import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { decodeFunctionData } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as PlanError from "../../PlanError.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import type { ExplainInput } from "./explain.ts"

/**
 * `PlanStale` for a plan whose ENSv2 token transfer no longer matches the name's token. Granting or revoking roles
 * regenerates a name's token id, so a transfer of the old id reverts although the account still owns the name:
 * `safeTransferFrom` as `ERC1155InsufficientBalance`, and `unsafeTransfer`, which sends from the old id's owner (none),
 * as `ERC1155MissingApprovalForAll`. Other registry calls take any version of the id and cannot go stale this way.
 *
 * @internal
 */
export const staleTransfer = (
  { context, error, plan, reader, revert }: ExplainInput
): Effect.Effect<Option.Option<EnsforgeError.EnsforgeError>> => {
  if (revert.errorName !== "ERC1155InsufficientBalance" && revert.errorName !== "ERC1155MissingApprovalForAll") {
    return Effect.succeed(Option.none())
  }

  const transfers = Arr.getSomes(plan.calls.map((call) =>
    Option.flatMap(
      Result.getSuccess(Result.try(() => decodeFunctionData({ abi: Abis.v2.permissionedRegistry, data: call.data }))),
      (decoded) => {
        if (decoded.functionName === "safeTransferFrom") {
          return Option.some({ registry: call.to, tokenId: decoded.args[2] })
        }
        if (decoded.functionName === "unsafeTransfer") {
          return Option.some({ registry: call.to, tokenId: decoded.args[1] })
        }

        return Option.none()
      }
    )
  ))

  return Effect.findFirst(transfers, ({ registry, tokenId }) =>
    readContractOrUndefined(reader, {
      address: registry,
      abi: Abis.v2.permissionedRegistry,
      functionName: "getTokenId",
      args: [tokenId]
    }).pipe(
      Effect.map((current) => current !== undefined && current !== tokenId),
      Effect.orElseSucceed(() => false)
    )).pipe(
      Effect.map(Option.map(({ registry, tokenId }): EnsforgeError.EnsforgeError =>
        new PlanError.PlanError({
          reason: new PlanError.PlanStale({
            detail: `token ${tokenId} of ${registry} has a new id since the plan was prepared: its roles changed`,
            cause: error
          }),
          ...context,
          contract: registry
        })
      ))
    )
}
