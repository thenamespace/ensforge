import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { type Address, decodeFunctionResult, encodeFunctionData, type Hex, multicall3Abi } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as ResolverError from "../../ResolverError.ts"
import { fromViem, isRevert } from "../errors/fromViem.ts"
import { fromRevert } from "../errors/revert.ts"
import { l2LocationOf, l2Reader } from "../name/location.ts"
import type { Parts } from "../name/parts.ts"
import { l2ResolverOf } from "../namespace/l2Resolver.ts"
import type { L2Location } from "../namespace/l2State.ts"
import { knownKind } from "../resolver/knownKind.ts"
import { call, readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { resolve } from "../rpc/universalResolver.ts"
import { encodeDnsAnswer } from "./dnsAnswer.ts"

/**
 * What a name's resolver answered to several record calls.
 *
 * @internal
 */
export interface Resolved {
  /** The resolver that answered, or `null` when the name has none. */
  readonly resolver: Address | null
  /** The ABI-encoded answer of each call; `undefined` when that call failed or the resolver lacks the profile. */
  readonly results: ReadonlyArray<Hex | undefined>
}

// A missing resolver or profile means "no records", and so does a gateway that does not know the name (HTTP 404), as
// ensjs and the ENS manager read it; strict reads fail with it instead.
const isNoRecords = (error: EnsforgeError.EnsforgeError): boolean =>
  (error._tag === "ResolverError"
    && (error.reason._tag === "ResolverNotFound" || error.reason._tag === "ResolverProfileUnsupported"))
  || (error._tag === "GatewayError" && error.reason._tag === "GatewayRequestFailed" && error.reason.status === 404)

const none = (calls: ReadonlyArray<Hex>): Resolved => ({ resolver: null, results: calls.map(() => undefined) })

// Several calls go as one `resolve(name, multicall(calls))`; one call is sent as is. A batch for an off-chain name
// goes to its gateway in one request, except when the call names batch gateways or CCIP-Read is off.
const resolveOnEthereum = Effect.fnUntraced(function*(
  reader: Reader,
  parts: Parts,
  calls: ReadonlyArray<Hex>,
  strict: boolean
): Effect.fn.Return<Resolved, EnsforgeError.EnsforgeError> {
  const [only] = calls
  const single = calls.length === 1 && only !== undefined
  const data = single
    ? only
    : encodeFunctionData({ abi: Abis.shared.multicallResolver, functionName: "multicall", args: [calls] })
  const batch = !single && reader.gatewayUrls === undefined && reader.client.ccipRead !== false

  // Loaded on demand: one-record reads never batch, and the batch path pulls in the resolver discovery reads.
  const read = batch
    ? Effect.flatMap(
      Effect.promise(() => import("./offchainBatch.ts")),
      ({ resolveBatch }) => resolveBatch(reader, parts, data, calls.length)
    )
    : resolve(reader, parts, data)
  const resolved = yield* read.pipe(
    Effect.catchIf((error) => !strict && isNoRecords(error), () => Effect.undefined)
  )
  if (resolved === undefined) return none(calls)

  const raw = single
    ? [resolved.data]
    : decodeFunctionResult({ abi: Abis.shared.multicallResolver, functionName: "multicall", data: resolved.data })
  // DNS names' records come from TXT records, and some DNS resolvers answer them unencoded.
  const results = knownKind(reader, resolved.resolver) === "dns"
    ? raw.map((result, index) => {
      const call = calls[index]

      return call === undefined ? result : encodeDnsAnswer(call, result)
    })
    : raw
  // An answer is ABI-encoded data: non-empty and 32-byte aligned. A failed call returns revert data, which starts
  // with a 4-byte selector, as ensjs checks too.
  const answered = results.map((result) => result !== "0x" && (result.length - 2) % 64 === 0 ? result : undefined)

  // When no call is answered, the read ends as a single call would: with the most telling failure, such as a gateway
  // failure, over a missing profile.
  if (!single && answered.every((result) => result === undefined)) {
    const context = { ...reader.context, contract: resolved.resolver, functionName: "resolve" }
    const telling = results
      .filter((result) => result !== "0x")
      .map((result) => fromRevert({ data: result }, { contract: resolved.resolver, contractKind: "resolver" }, context))
      .find((error) =>
        !(error._tag === "ChainError" && error.reason._tag === "ContractReverted")
        && !(error._tag === "ResolverError" && error.reason._tag === "ResolverProfileUnsupported")
      )
    const error = telling ?? new ResolverError.ResolverError({
      reason: new ResolverError.ResolverProfileUnsupported({}),
      ...context
    })
    if (strict || !isNoRecords(error)) return yield* error
  }

  return { resolver: resolved.resolver, results: answered }
})

// Each call to `resolver`, answered, or `undefined` when it reverts: a profile the resolver lacks.
const callEach = (
  reader: Reader,
  resolver: Address,
  calls: ReadonlyArray<Hex>
): Effect.Effect<ReadonlyArray<Hex | undefined>, EnsforgeError.EnsforgeError> => {
  const multicall3 = reader.client.chain?.contracts?.multicall3?.address
  if (multicall3 !== undefined) {
    return readContract(reader, {
      address: multicall3,
      abi: multicall3Abi,
      functionName: "aggregate3",
      args: [calls.map((callData) => ({ target: resolver, allowFailure: true, callData }))]
    }).pipe(
      Effect.map((results) =>
        results.map(({ returnData, success }) => success && returnData !== "0x" ? returnData : undefined)
      )
    )
  }

  // A chain ensforge has no Multicall3 for: one call at a time.
  return Effect.forEach(calls, (data) =>
    call(reader, { to: resolver, data }).pipe(
      Effect.catchIf((failure) => isRevert(failure.cause), () => Effect.undefined),
      Effect.mapError((failure) => fromViem(failure.cause, { ...reader.context, contract: resolver }, "resolver"))
    ), { concurrency: "unbounded" })
}

// Record calls answered by a name's resolver on its L2, as the Universal Resolver answers them on Ethereum.
const resolveOnL2 = Effect.fnUntraced(function*(
  reader: Reader,
  location: L2Location,
  parts: Parts,
  calls: ReadonlyArray<Hex>,
  strict: boolean
): Effect.fn.Return<Resolved, EnsforgeError.EnsforgeError> {
  const resolver = yield* l2ResolverOf(reader, location, parts)
  if (resolver === null) {
    if (!strict) return none(calls)

    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverNotFound({ ensName: parts.name }),
      ...reader.context
    })
  }

  const results = yield* callEach(reader, resolver, calls)
  if (strict && results.every((result) => result === undefined)) {
    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverProfileUnsupported({}),
      ...reader.context,
      contract: resolver
    })
  }

  return { resolver, results }
})

/**
 * Resolves record calls for a name where it lives: on its L2 for a name in an L2 namespace the client reaches, else
 * through the Universal Resolver. The Ethereum read starts at once and is dropped when the name turns out to live on
 * an L2, so names in ENS cost no extra round. Reads at a past block number stay on Ethereum: its block numbers mean
 * nothing on an L2.
 *
 * @internal
 */
export const resolveCalls = Effect.fnUntraced(function*(
  reader: Reader,
  parts: Parts,
  calls: ReadonlyArray<Hex>,
  strict: boolean
): Effect.fn.Return<Resolved, EnsforgeError.EnsforgeError> {
  const ethereum = yield* Effect.forkChild(resolveOnEthereum(reader, parts, calls, strict))
  if (reader.blockNumber !== undefined) return yield* Fiber.join(ethereum)

  // A name that cannot be located is read through Ethereum, which reports what went wrong.
  const location = yield* l2LocationOf(reader, parts).pipe(Effect.orElseSucceed(() => null))
  const l2 = location === null ? null : yield* Effect.fromResult(l2Reader(reader, location, strict))
  if (location === null || l2 === null) return yield* Fiber.join(ethereum)

  yield* Fiber.interrupt(ethereum)

  return yield* resolveOnL2(l2, location, parts, calls, strict)
})
