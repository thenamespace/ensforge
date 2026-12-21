import * as Abis from "@ensforge/contracts/Abis"
import * as InterfaceIds from "@ensforge/contracts/InterfaceIds"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { decodeFunctionResult, encodeFunctionData, type Hex } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type { Parts } from "../name/parts.ts"
import { inheritedResolver } from "../name/served.ts"
import { knownKind } from "../resolver/knownKind.ts"
import { call, readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { findResolver, resolve, type Resolved } from "../rpc/universalResolver.ts"

// The whole `multicall` sent to the name's ENSIP-10 resolver, so its gateway answers every call in one request;
// `undefined` when the resolver is not extended, is one of ENS's DNS resolvers, or the answer does not hold one result
// per call.
const resolveDirectly = Effect.fnUntraced(function*(
  reader: Reader,
  parts: Parts,
  data: Hex,
  count: number
): Effect.fn.Return<Resolved | undefined, EnsforgeError.EnsforgeError> {
  const served = yield* inheritedResolver(reader, parts, yield* findResolver(reader, parts))
  // DNS resolvers answer through DNSSEC proofs of one TXT record, not a gateway that takes a batch.
  if (served === null || knownKind(reader, served.address) === "dns") return undefined

  const extended = yield* readContractOrUndefined(reader, {
    address: served.address,
    abi: Abis.shared.erc165,
    functionName: "supportsInterface",
    args: [InterfaceIds.resolverProfiles.extended]
  })
  if (extended !== true) return undefined

  const answer = yield* call(reader, {
    to: served.address,
    data: encodeFunctionData({ abi: Abis.shared.extendedResolver, functionName: "resolve", args: [parts.dns, data] })
  }).pipe(Effect.orElseSucceed(() => undefined))
  if (answer === undefined || answer === "0x") return undefined

  // A gateway that does not take a batch may answer anything: only one result per call counts.
  const result = Result.try(() => {
    const encoded = decodeFunctionResult({ abi: Abis.shared.extendedResolver, functionName: "resolve", data: answer })
    const results = decodeFunctionResult({
      abi: Abis.shared.multicallResolver,
      functionName: "multicall",
      data: encoded
    })

    return results.length === count ? encoded : undefined
  })
  const encoded = Result.getOrUndefined(result)

  return encoded === undefined ? undefined : { data: encoded, resolver: served.address }
})

/**
 * Several record calls, ABI-encoded as one `multicall`, resolved through the Universal Resolver, except for an
 * off-chain name: the Universal Resolver splits a batch into one gateway request per call unless the resolver
 * advertises ERC-7996 multicall, which off-chain resolvers rarely do, and gateways rate-limit per client.
 *
 * **Details**
 *
 * The Universal Resolver is called first with CCIP-Read off, so a name on chain costs one call as before. When it
 * answers with an `OffchainLookup`, the batch goes whole to the name's ENSIP-10 resolver, which forwards it to its
 * gateway as one request, as ensjs 5.2.8 does. A resolver or gateway that rejects the batch falls back to the
 * Universal Resolver.
 *
 * @internal
 */
export const resolveBatch = Effect.fnUntraced(function*(
  reader: Reader,
  parts: Parts,
  data: Hex,
  count: number
): Effect.fn.Return<Resolved, EnsforgeError.EnsforgeError> {
  const onChain = yield* resolve(reader, parts, data, { ccipRead: false }).pipe(
    // With CCIP-Read off, the lookup an off-chain name raises reads as CCIP-Read being disabled.
    Effect.catchIf(
      (error) => error._tag === "ConfigError" && error.reason._tag === "CcipReadDisabled",
      () => Effect.undefined
    )
  )
  if (onChain !== undefined) return onChain

  const direct = yield* resolveDirectly(reader, parts, data, count).pipe(
    // A resolver read that fails leaves the batch to the Universal Resolver, which reports what went wrong.
    Effect.orElseSucceed(() => undefined)
  )

  return direct ?? (yield* resolve(reader, parts, data))
})
