import * as Abis from "@ensforge/contracts/Abis"
import * as InterfaceIds from "@ensforge/contracts/InterfaceIds"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as ResolverError from "../../ResolverError.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import type { ExplainInput } from "./explain.ts"

/**
 * `ResolverOffchain` for a resolver write the resolver cannot take on this chain: an EIP-3668 `OffchainLookup`,
 * which a transaction cannot follow, or an ENSIP-10 extended resolver reverting without a reason. ERC-5559 and
 * ERC-7884 refusals are typed by the revert map already.
 *
 * @internal
 */
export const offchainWriteRefusal = (
  { context, error, reader, revert }: ExplainInput
): Effect.Effect<Option.Option<EnsforgeError.EnsforgeError>> => {
  const refused = (detail: string): Option.Option<EnsforgeError.EnsforgeError> =>
    Option.some(
      new ResolverError.ResolverError({
        reason: new ResolverError.ResolverOffchain({ storage: "gateway", detail, cause: error }),
        ...context
      })
    )
  if (revert.errorName === "OffchainLookup") {
    return Effect.succeed(refused("it answered with an OffchainLookup (EIP-3668), which a transaction cannot follow"))
  }

  const empty = revert.errorName === undefined && (revert.data === undefined || revert.data === "0x")
  if (!empty || revert.contract === undefined) return Effect.succeed(Option.none())

  // Bounded as EIP-165 bounds `supportsInterface`: a resolver that does not answer is not an extended one.
  return readContractOrUndefined(reader, {
    address: revert.contract,
    abi: Abis.shared.erc165,
    functionName: "supportsInterface",
    args: [InterfaceIds.resolverProfiles.extended],
    gas: BigInt(30_000)
  }).pipe(
    Effect.map((extended) =>
      extended === true ? refused("it is an extended resolver (ENSIP-10) and reverted without a reason") : Option.none()
    ),
    Effect.orElseSucceed(Option.none)
  )
}
