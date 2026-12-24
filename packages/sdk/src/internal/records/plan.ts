import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import { type Address, decodeFunctionResult, encodeFunctionData, type Hex, isHex, size, zeroHash } from "viem"

import type * as ContentHashModel from "../../ContentHash.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Records from "../../Records.ts"
import { nonZero } from "../address.ts"
import * as CoinType from "../coinType/coinType.ts"
import { decodeAbiRecord } from "./abi.ts"
import type { Answer } from "./resolve.ts"

/**
 * The records read for a selection. Each field exists only when it was selected; `Records.get` narrows the type.
 *
 * @internal
 */
export interface Output {
  readonly texts?: Readonly<Record<string, string | null>>
  readonly addresses?: Readonly<Record<string, string | null>>
  readonly contentHash?: ContentHashModel.Decoded | null
  readonly abi?: Records.AbiRecord | null
  readonly pubkey?: { readonly x: Hex; readonly y: Hex } | null
  readonly nameRecord?: string | null
  readonly interfaces?: Readonly<Record<Hex, Address | null>>
  readonly data?: Readonly<Record<string, Hex | null>>
}

/**
 * The resolver calls of a selection, in order, and how their answers become records.
 *
 * @internal
 */
export interface Plan {
  readonly calls: ReadonlyArray<Hex>
  /**
   * Assembles the answers, one per call. A record whose lookup failed is `null`; with `strict` it fails with the
   * lookup's error instead.
   */
  readonly assemble: (
    results: ReadonlyArray<Answer>,
    strict?: boolean
  ) => Effect.Effect<Output, EnsforgeError.EnsforgeError>
}

interface Collected {
  readonly texts: Record<string, string | null>
  readonly addresses: Record<string, string | null>
  readonly interfaces: Record<Hex, Address | null>
  readonly data: Record<string, Hex | null>
  contentHash: ContentHashModel.Decoded | null
  abi: Records.AbiRecord | null
  pubkey: { readonly x: Hex; readonly y: Hex } | null
  nameRecord: string | null
  /** The errors of the lookups that left a record unknown. */
  readonly failures: Array<EnsforgeError.EnsforgeError>
}

type Use = (
  answer: Answer,
  collected: Collected,
  results: ReadonlyArray<Answer>
) => Effect.Effect<void> | void

const isFailure = (answer: Answer): answer is EnsforgeError.EnsforgeError =>
  answer !== undefined && !Predicate.isString(answer)

const answered = (answer: Answer): Hex | undefined => isFailure(answer) ? undefined : answer

// ENSIP-19's default EVM coin type: the address of EVM chains without one of their own.
const defaultEvmCoinType = BigInt(0x8000_0000)
const ethCoinType = BigInt(60)
// ENSIP-4's content types: JSON, zlib-compressed JSON, CBOR and URI.
const allAbiContentTypes = BigInt(1 | 2 | 4 | 8)

// A resolver may answer with anything: an answer that does not decode is no record.
const orNull = <A>(read: () => A): A | null => Result.getOrNull(Result.try(read))

// Address-record bytes, or `undefined` for an answer that is not ABI-encoded bytes: World's resolver answers
// `addr(bytes32,uint256)` with a bare address word.
const addressBytes = (result: Hex | undefined): Hex | undefined =>
  result === undefined
    ? undefined
    : orNull(() => decodeFunctionResult({ abi: Abis.shared.addressResolver, functionName: "addr", data: result }))
      ?? undefined

const toAddress = (
  coinType: bigint,
  bytes: Hex | undefined,
  coders: ReadonlyMap<bigint, CoinType.Coder | undefined>
): string | null =>
  bytes === undefined || bytes === "0x"
    ? null
    : Result.getOrNull(CoinType.decodeAddress(coinType, bytes, coders.get(coinType)))

/**
 * Plans the resolver calls for a selection of `node`'s records. Fails with `InputError` (`InvalidCoinType`) for a coin
 * ensforge does not know.
 *
 * @internal
 */
export const plan = Effect.fnUntraced(function*(
  node: Hex,
  selection: Records.Selection,
  context: EnsforgeError.Context
): Effect.fn.Return<Plan, InputError.InputError> {
  const coins = selection.addresses ?? []
  // Symbols and non-EVM codecs weigh more than the rest of a read: they load only for the coins that need them, and
  // each non-EVM coin loads only its own codec.
  const registry = coins.some((coin) => Predicate.isString(coin) || !CoinType.isEvm(coin))
    ? yield* Effect.promise(() => import("../coinType/registry.ts"))
    : undefined
  const coinTypes = yield* Effect.fromResult(
    Result.all(
      coins.map((coin) => registry === undefined ? Result.succeed(BigInt(coin)) : registry.fromInput(coin, context))
    )
  )
  const nonEvm = coinTypes.filter((coinType) => !CoinType.isEvm(coinType))
  const coders = nonEvm.length === 0
    ? new Map<bigint, CoinType.Coder | undefined>()
    : yield* Effect.flatMap(
      Effect.promise(() => import("../coinType/coders.ts")),
      (Coders) => Coders.loadCoders(nonEvm)
    )

  const calls: Array<Hex> = []
  const uses: Array<readonly [number, Use]> = []
  const add = (call: Hex, use: (result: Hex | undefined, collected: Collected) => Effect.Effect<void> | void) =>
    uses.push([calls.push(call) - 1, (answer, collected) => {
      if (isFailure(answer)) collected.failures.push(answer)

      return use(answered(answer), collected)
    }])

  // EVM chains other than Ethereum fall back to the default EVM address (ENSIP-19), and ETH also asks the legacy
  // `addr(bytes32)` for resolvers older than ENSIP-9. Both ride at the end of the same request.
  const needsDefault = coinTypes.some((coinType) => CoinType.isEvm(coinType) && coinType !== ethCoinType)
  const needsLegacyEth = coinTypes.includes(ethCoinType)

  for (const key of selection.texts ?? []) {
    add(encodeFunctionData({ abi: Abis.shared.textResolver, functionName: "text", args: [node, key] }), (r, c) => {
      const value = r === undefined
        ? null
        : orNull(() => decodeFunctionResult({ abi: Abis.shared.textResolver, functionName: "text", data: r }))
      c.texts[key] = value === "" ? null : value
    })
  }

  for (const [index, coin] of coins.entries()) {
    const coinType = coinTypes[index] ?? ethCoinType
    const isEth = coinType === ethCoinType
    const call = calls.push(
      encodeFunctionData({ abi: Abis.shared.addressResolver, functionName: "addr", args: [node, coinType] })
    )
    uses.push([call - 1, (answer, c, results) => {
      const own = addressBytes(answered(answer))
      // Only a coin without a record of its own uses the default: a zero address set on purpose blocks it, and a lookup
      // that failed may hide one. Both `addr` forms read the same ETH record, so either one's answer counts.
      const fallsBack = isEth
        ? own === undefined
        : CoinType.isEvm(coinType) && !isFailure(answer) && (own === undefined || own === "0x")
      // The shared answers follow one call per use.
      const shared = fallsBack ? results[uses.length + (isEth && needsDefault ? 1 : 0)] : undefined
      const bytes = !fallsBack ? own : isEth ? legacyEth(answered(shared)) : addressBytes(answered(shared))

      if (bytes === undefined) c.failures.push(...[answer, shared].filter(isFailure))
      c.addresses[String(coin)] = toAddress(coinType, bytes, coders)
    }])
  }

  for (const id of selection.interfaces ?? []) {
    if (!isHex(id) || size(id) !== 4) {
      return yield* new InputError.InputError({
        reason: new InputError.InvalidRecordValue({
          input: id,
          record: "interfaces",
          detail: "an interface ID is 4 bytes of hex"
        }),
        ...context
      })
    }

    add(
      encodeFunctionData({
        abi: Abis.shared.interfaceResolver,
        functionName: "interfaceImplementer",
        args: [node, id]
      }),
      (r, c) => {
        c.interfaces[id] = r === undefined ?
          null :
          nonZero(orNull(() =>
            decodeFunctionResult({
              abi: Abis.shared.interfaceResolver,
              functionName: "interfaceImplementer",
              data: r
            })
          ))
      }
    )
  }

  for (const key of selection.data ?? []) {
    add(encodeFunctionData({ abi: Abis.shared.dataResolver, functionName: "data", args: [node, key] }), (r, c) => {
      const value = r === undefined
        ? null
        : orNull(() => decodeFunctionResult({ abi: Abis.shared.dataResolver, functionName: "data", data: r }))
      c.data[key] = value === "0x" ? null : value
    })
  }

  if (selection.contentHash === true) {
    add(
      encodeFunctionData({ abi: Abis.shared.contenthashResolver, functionName: "contenthash", args: [node] }),
      (r, c) => {
        const bytes = r === undefined ?
          null :
          orNull(() =>
            decodeFunctionResult({ abi: Abis.shared.contenthashResolver, functionName: "contenthash", data: r })
          )
        if (bytes === null) return

        // The content hash codecs load only for the reads that select the record.
        return Effect.map(Effect.promise(() => import("../contentHash/contentHash.ts")), (ContentHash) => {
          c.contentHash = Result.getOrNull(ContentHash.decode(bytes))
        })
      }
    )
  }

  if (selection.abi !== undefined) {
    const contentTypes = selection.abi === true ? allAbiContentTypes : selection.abi.contentTypes
    add(
      encodeFunctionData({ abi: Abis.shared.abiResolver, functionName: "ABI", args: [node, contentTypes] }),
      (r, c) => {
        const decoded = r === undefined
          ? null
          : orNull(() => decodeFunctionResult({ abi: Abis.shared.abiResolver, functionName: "ABI", data: r }))
        if (decoded === null) return

        return Effect.map(decodeAbiRecord(decoded[0], decoded[1]), (record) => {
          c.abi = record
        })
      }
    )
  }

  if (selection.pubkey === true) {
    add(encodeFunctionData({ abi: Abis.shared.pubkeyResolver, functionName: "pubkey", args: [node] }), (r, c) => {
      const decoded = r === undefined
        ? null
        : orNull(() => decodeFunctionResult({ abi: Abis.shared.pubkeyResolver, functionName: "pubkey", data: r }))
      c.pubkey = decoded === null || (decoded[0] === zeroHash && decoded[1] === zeroHash)
        ? null
        : { x: decoded[0], y: decoded[1] }
    })
  }

  if (selection.nameRecord === true) {
    add(encodeFunctionData({ abi: Abis.shared.nameResolver, functionName: "name", args: [node] }), (r, c) => {
      const value = r === undefined
        ? null
        : orNull(() => decodeFunctionResult({ abi: Abis.shared.nameResolver, functionName: "name", data: r }))
      c.nameRecord = value === "" ? null : value
    })
  }

  if (needsDefault) {
    calls.push(
      encodeFunctionData({ abi: Abis.shared.addressResolver, functionName: "addr", args: [node, defaultEvmCoinType] })
    )
  }
  if (needsLegacyEth) {
    calls.push(encodeFunctionData({ abi: Abis.shared.addrResolver, functionName: "addr", args: [node] }))
  }

  return {
    calls,
    assemble: (results, strict = false) => {
      const collected: Collected = {
        texts: {},
        addresses: {},
        interfaces: {},
        data: {},
        contentHash: null,
        abi: null,
        pubkey: null,
        nameRecord: null,
        failures: []
      }

      return Effect.forEach(uses, ([index, use]) => use(results[index], collected, results) ?? Effect.void, {
        discard: true
      }).pipe(Effect.flatMap(() => {
        const [failure] = collected.failures

        return strict && failure !== undefined ? Effect.fail(failure) : Effect.succeed({
          ...(selection.texts === undefined ? {} : { texts: collected.texts }),
          ...(selection.addresses === undefined ? {} : { addresses: collected.addresses }),
          ...(selection.interfaces === undefined ? {} : { interfaces: collected.interfaces }),
          ...(selection.data === undefined ? {} : { data: collected.data }),
          ...(selection.contentHash === true ? { contentHash: collected.contentHash } : {}),
          ...(selection.abi === undefined ? {} : { abi: collected.abi }),
          ...(selection.pubkey === true ? { pubkey: collected.pubkey } : {}),
          ...(selection.nameRecord === true ? { nameRecord: collected.nameRecord } : {})
        })
      }))
    }
  }
})

// The legacy `addr(bytes32)` answer as address-record bytes.
const legacyEth = (result: Hex | undefined): Hex | undefined => {
  if (result === undefined) return undefined

  const address = nonZero(
    orNull(() => decodeFunctionResult({ abi: Abis.shared.addrResolver, functionName: "addr", data: result }))
  )

  return address ?? undefined
}
