import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Address, decodeFunctionResult, encodeFunctionData, type Hex } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { nonZero } from "../address.ts"
import { fromViem, isRevert } from "../errors/fromViem.ts"
import { describe } from "../resolver/describe.ts"
import { knownKind } from "../resolver/knownKind.ts"
import { behindEnsV1Bridge, servingResolver } from "../resolver/serving.ts"
import { call } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import type { FoundResolver } from "../rpc/universalResolver.ts"
import type { Parts } from "./parts.ts"

/**
 * The resolver that serves a name without one of its own, from what `findResolver` returned: the ENSv1 resolver
 * behind the ENSv1 bridge or a DNS TLD resolver, or a parent's resolver when it is an ENSIP-10 extended resolver (a
 * parent's resolver serves its children only through `resolve`).
 *
 * @internal
 */
export const inheritedResolver = Effect.fnUntraced(function*(
  reader: Reader,
  parts: Parts,
  found: FoundResolver | null
): Effect.fn.Return<FoundResolver | null, EnsforgeError.EnsforgeError> {
  let served = yield* servingResolver(reader, parts.name, found)
  // ENSv2's DNS TLD resolvers answer with the ENSv1 resolver of the name or an ancestor when there is one (`cb.id`
  // under `id`), and with DNSSEC otherwise.
  if (served !== null && knownKind(reader, served.address) === "dns") {
    const v1 = yield* behindEnsV1Bridge(reader, parts.name)
    if (v1 !== null && knownKind(reader, v1.address) !== "dns") served = v1
  }
  if (served === null || !served.inherited) return served

  const { profiles } = yield* describe(reader, served.address, parts.node)

  return profiles.extended ? served : null
})

// A resolver may answer `resolve` with anything: only a well-formed, non-zero `addr` counts.
const servesAddress = (data: Hex | undefined): boolean => {
  if (data === undefined || data === "0x") return false

  return Result.getOrElse(
    Result.try(() => {
      const encoded = decodeFunctionResult({ abi: Abis.shared.extendedResolver, functionName: "resolve", data })
      if (encoded === "0x") return false

      return nonZero(decodeFunctionResult({ abi: Abis.shared.addrResolver, functionName: "addr", data: encoded })) !==
        null
    }),
    () => false
  )
}

/**
 * How a parent's extended resolver serves a name no registry holds: `offchain` when it answers with an
 * `OffchainLookup` (a gateway answers, whether or not it knows the label), `wildcard` when it answers `addr` on chain,
 * and `null` when it does not serve it (ENSv2 resolvers declare ENSIP-10 without answering for labels their registry
 * lacks). One `eth_call` with CCIP-Read off, so no gateway is contacted. ENS's DNS resolvers are skipped: a DNS name
 * without an ENS record stays `available`, to be claimed.
 *
 * @internal
 */
export const probeServed = (
  reader: Reader,
  parts: Parts,
  resolver: Address
): Effect.Effect<"offchain" | "wildcard" | null, EnsforgeError.EnsforgeError> => {
  if (knownKind(reader, resolver) === "dns") return Effect.succeed(null)

  const context = { ...reader.context, contract: resolver, functionName: "resolve" }
  const data = encodeFunctionData({
    abi: Abis.shared.extendedResolver,
    functionName: "resolve",
    args: [parts.dns, encodeFunctionData({ abi: Abis.shared.addrResolver, functionName: "addr", args: [parts.node] })]
  })

  return call(reader, { to: resolver, data, ccipRead: false }).pipe(
    Effect.map((answer): "offchain" | "wildcard" | null => servesAddress(answer) ? "wildcard" : null),
    Effect.catch((failure) => {
      const error = fromViem(failure.cause, context, "resolver")
      if (!isRevert(failure.cause)) return Effect.fail(error)

      // With CCIP-Read off, an `OffchainLookup` the resolver raised itself reads as CCIP-Read being disabled.
      return Effect.succeed<"offchain" | null>(
        error._tag === "ConfigError" && error.reason._tag === "CcipReadDisabled" ? "offchain" : null
      )
    })
  )
}
