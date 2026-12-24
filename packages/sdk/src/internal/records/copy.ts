import * as Abis from "@ensforge/contracts/Abis"
import * as InterfaceIds from "@ensforge/contracts/InterfaceIds"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import {
  type Abi,
  type Address,
  type ContractFunctionArgs,
  type ContractFunctionName,
  type ContractFunctionReturnType,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  type Hex,
  zeroAddress,
  zeroHash
} from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Records from "../../Records.ts"
import * as CoinType from "../coinType/coinType.ts"
import { fromViem, isRevert } from "../errors/fromViem.ts"
import type { Parts } from "../name/parts.ts"
import { call } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * The record keys a copy reads: what an indexer's inventory lists, or the common keys.
 *
 * @internal
 */
export interface RecordSelection {
  readonly texts: ReadonlyArray<string>
  readonly coinTypes: ReadonlyArray<bigint>
  readonly contentHash: boolean
  readonly abi: boolean
  readonly interfaces: ReadonlyArray<Hex>
  readonly data: ReadonlyArray<string>
  readonly nameRecord: boolean
  /**
   * Also read the ABI, the `name` record and the public key, which an indexer may not list: a profile the resolver
   * lacks counts as not set. A public key is never copied, as no ENSv2 resolver stores one: one that is set is
   * reported `pubkey`.
   */
  readonly probe: boolean
  /**
   * Leave out EVM coins without an address of their own, which only answer with the default EVM address (ENSIP-19), so
   * they keep following the default. For a copy to a resolver that falls back to it too.
   */
  readonly inheritDefault?: boolean | undefined
}

/**
 * The records a resolver holds for a name, as `Records.set` writes them, and the keys that could not be read: a
 * profile the resolver reverts on (an off-chain resolver, which is never asked through its gateway), or bytes no
 * codec decodes or writes back, or a public key (`probe`). Keys use the indexer's spelling (`text:url`, `addr:60`, `contenthash`, `abi:2`).
 *
 * @internal
 */
export interface RecordCopy {
  readonly changes: Records.Changes
  readonly unreadable: ReadonlyArray<string>
  /** The keys of `unreadable` that do hold a record, in a form no copy can write. */
  readonly held: ReadonlyArray<string>
}

// ENSIP-4 content types, each read on its own: `ABI` answers only the first type a mask matches.
const abiContentTypes: ReadonlyArray<bigint> = [BigInt(1), BigInt(2), BigInt(4), BigInt(8)]
const ethCoinType = BigInt(60)
// ENSIP-19's default EVM coin type.
const defaultEvmCoinType = BigInt(0x8000_0000)

type Read<A extends Abi, F extends ContractFunctionName<A, "pure" | "view">> = ContractFunctionReturnType<
  A,
  "pure" | "view",
  F
>

/**
 * Reads the records `selection` names straight from `resolver`, byte for byte: no Universal Resolver, no ENSv1
 * bridge, no CCIP-Read. A resolver that answers only through ENSIP-10 `resolve` (a PermissionedResolver, an on-chain
 * wildcard resolver) is read through it. ENSv1's first resolvers are covered too: the ETH-only `addr(node)` when
 * `addr(node, 60)` reverts, and the Swarm hash of `content(node)` when `contenthash` reverts.
 *
 * @internal
 */
export const readRecordCopy = Effect.fnUntraced(function*(
  reader: Reader,
  resolver: Address,
  parts: Parts,
  selection: RecordSelection
): Effect.fn.Return<RecordCopy, EnsforgeError.EnsforgeError> {
  const node = parts.node
  // `Option.none()` when the resolver reverts or answers nothing: the profile is not readable there.
  const direct = (data: Hex): Effect.Effect<Option.Option<Hex>, EnsforgeError.EnsforgeError> =>
    call(reader, { to: resolver, data, ccipRead: false }).pipe(
      Effect.map((result) => result === undefined || result === "0x" ? Option.none() : Option.some(result)),
      Effect.catchIf((failure) => isRevert(failure.cause), () => Effect.succeed(Option.none<Hex>())),
      Effect.mapError((failure) => fromViem(failure.cause, { ...reader.context, contract: resolver }))
    )
  const extended = Option.getOrElse(
    yield* direct(
      encodeFunctionData({
        abi: Abis.shared.erc165,
        functionName: "supportsInterface",
        args: [InterfaceIds.resolverProfiles.extended]
      })
    ),
    () => zeroHash
  ) !== zeroHash

  const read = <const A extends Abi, F extends ContractFunctionName<A, "pure" | "view">>(
    abi: A,
    functionName: F,
    args: ContractFunctionArgs<A, "pure" | "view", F>
  ): Effect.Effect<Option.Option<Read<A, F>>, EnsforgeError.EnsforgeError> => {
    // viem relates a runtime ABI to its function only through these overloads; the parameters checked it already.
    const data = encodeFunctionData({ abi: abi as Abi, functionName, args } as never)
    const decode = (result: Hex) =>
      Option.fromNullishOr(
        Result.getOrUndefined(
          Result.try(() => decodeFunctionResult({ abi: abi as Abi, functionName, data: result } as never))
        ) as Read<A, F> | undefined
      )
    const viaResolve = extended
      ? direct(
        encodeFunctionData({ abi: Abis.shared.extendedResolver, functionName: "resolve", args: [parts.dns, data] })
      )
        .pipe(
          Effect.map(Option.flatMap((result) =>
            Option.fromNullishOr(
              Result.getOrUndefined(
                Result.try(() =>
                  decodeFunctionResult({ abi: Abis.shared.extendedResolver, functionName: "resolve", data: result })
                )
              )
            )
          ))
        )
      : Effect.succeed(Option.none<Hex>())

    return direct(data).pipe(
      Effect.flatMap((answer) => Option.isSome(answer) ? Effect.succeed(answer) : viaResolve),
      Effect.map(Option.flatMap(decode))
    )
  }

  const unreadable: Array<string> = []
  const held: Array<string> = []
  // The value a key holds, `null` when it is not set, `undefined` when it cannot be read.
  const settle = <A, B>(key: string, answer: Option.Option<A>, value: (a: A) => B | null): B | null =>
    Option.match(answer, {
      onNone: () => {
        unreadable.push(key)

        return null
      },
      onSome: value
    })
  const forEach = <A, B>(keys: ReadonlyArray<A>, f: (key: A) => Effect.Effect<B, EnsforgeError.EnsforgeError>) =>
    Effect.forEach(keys, f, { concurrency: "unbounded" })

  const texts = yield* forEach(selection.texts, (key) =>
    Effect.map(
      read(Abis.shared.textResolver, "text", [node, key]),
      (answer) => [key, settle(`text:${key}`, answer, (text) => text === "" ? null : text)] as const
    ))

  const coinBytes = yield* forEach(
    selection.coinTypes,
    (coinType) =>
      read(Abis.shared.addressResolver, "addr", [node, coinType]).pipe(
        Effect.flatMap((answer) =>
          Option.isNone(answer) && coinType === ethCoinType
            ? Effect.map(read(Abis.shared.addrResolver, "addr", [node]), Option.map((address): Hex => address))
            : Effect.succeed(answer)
        ),
        Effect.map((answer) =>
          [coinType, settle(`addr:${coinType}`, answer, (bytes) => bytes === "0x" ? null : bytes)] as const
        )
      )
  )
  // A coin's codec loads only when the resolver holds an address for it.
  const nonEvm = Arr.filterMap(
    coinBytes,
    ([coinType, bytes]) => bytes !== null && !CoinType.isEvm(coinType) ? Result.succeed(coinType) : Result.failVoid
  )
  const coders = nonEvm.length === 0
    ? new Map<bigint, CoinType.Coder | undefined>()
    : yield* Effect.flatMap(
      Effect.promise(() => import("../coinType/coders.ts")),
      (Coders) => Coders.loadCoders(nonEvm)
    )
  const defaultBytes = coinBytes.find(([coinType]) => coinType === defaultEvmCoinType)?.[1] ?? null
  const inherits = ([coinType, bytes]: readonly [bigint, Hex | null]) =>
    selection.inheritDefault === true && bytes !== null && bytes === defaultBytes && CoinType.isEvm(coinType)
      && coinType !== defaultEvmCoinType
      // A resolver without `hasAddr` cannot tell: the address stays the coin's own.
      ? Effect.map(
        read(Abis.shared.hasAddressResolver, "hasAddr", [node, coinType]),
        (own) => Option.isSome(own) && !own.value
      )
      : Effect.succeed(false)
  const owned = yield* Effect.filter(coinBytes, (coin) => Effect.map(inherits(coin), (inherited) => !inherited), {
    concurrency: "unbounded"
  })
  const addresses: Array<readonly [string, string | null]> = []
  for (const [coinType, bytes] of owned) {
    if (bytes === null) continue

    const coder = coders.get(coinType)
    const decoded = CoinType.decodeAddress(coinType, bytes, coder)
    // Some codecs decode bytes they refuse to encode, or encode them as others.
    const rewritten = Result.flatMap(
      decoded,
      (address) => address === null ? Result.succeed(bytes) : CoinType.encodeAddress(coinType, address, coder)
    )
    if (Result.isFailure(decoded) || Result.isFailure(rewritten) || rewritten.success !== bytes.toLowerCase()) {
      held.push(`addr:${coinType}`)
    } else {
      // A zero address set on purpose keeps a coin off the default address, so it is copied where there is one.
      addresses.push([String(coinType), decoded.success ?? (defaultBytes === null ? null : zeroAddress)])
    }
  }

  let contentHash: string | null = null
  if (selection.contentHash) {
    const encoded = yield* read(Abis.shared.contenthashResolver, "contenthash", [node])
    // The first resolvers stored a Swarm hash with `content`; ENSIP-7 spells it `bzz://`.
    const legacy = Option.isNone(encoded) ? yield* read(Abis.shared.contentResolver, "content", [node]) : Option.none()
    if (Option.isSome(legacy)) {
      contentHash = legacy.value === zeroHash ? null : `bzz://${legacy.value.slice(2)}`
    } else if (Option.isNone(encoded)) {
      unreadable.push("contenthash")
    } else {
      const ContentHash = yield* Effect.promise(() => import("../contentHash/contentHash.ts"))
      const decoded = ContentHash.decode(encoded.value)
      const uri = Result.isSuccess(decoded) ? decoded.success?.uri ?? null : null
      const rewritten = uri === null ? undefined : Result.getOrUndefined(ContentHash.encode(uri))
      // Some records decode to a URI ensforge refuses to write, such as an IPNS name that inlines a domain, and a Swarm
      // feed would be written as a manifest. IPFS and IPNS records of the first CID version are written as the second.
      if (
        Result.isFailure(decoded)
        || (uri !== null && (rewritten === undefined
          || (decoded.success?.protocol === "bzz" && rewritten !== encoded.value.toLowerCase())))
      ) {
        held.push("contenthash")
      } else {
        contentHash = uri
      }
    }
  }

  // `Records.Changes` holds one ABI record: the first content type is copied, any other one is left behind.
  const abis = selection.abi || selection.probe
    ? Arr.getSomes(
      yield* forEach(abiContentTypes, (contentType) => read(Abis.shared.abiResolver, "ABI", [node, contentType]))
    )
    : []
  const [abi, ...otherAbis] = Arr.filter(abis, ([, bytes]) => bytes !== "0x")
  for (const [contentType] of otherAbis) held.push(`abi:${contentType}`)

  const interfaces = yield* forEach(selection.interfaces, (id) =>
    Effect.map(
      read(Abis.shared.interfaceResolver, "interfaceImplementer", [node, id]),
      (answer) =>
        [
          id,
          settle(`interface:${id}`, answer, (address) => address === zeroAddress ? null : getAddress(address))
        ] as const
    ))
  const data = yield* forEach(selection.data, (key) =>
    Effect.map(
      read(Abis.shared.dataResolver, "data", [node, key]),
      (answer) => [key, settle(`data:${key}`, answer, (bytes) => bytes === "0x" ? null : bytes)] as const
    ))
  const nameAnswer = selection.nameRecord || selection.probe
    ? yield* read(Abis.shared.nameResolver, "name", [node])
    : Option.none<string>()
  const nameRecord = selection.nameRecord
    ? settle("name", nameAnswer, (value) => value === "" ? null : value)
    : Option.getOrNull(Option.filter(nameAnswer, (value) => value !== ""))
  if (selection.probe) {
    const pubkey = yield* read(Abis.shared.pubkeyResolver, "pubkey", [node])
    if (Option.isSome(pubkey) && (pubkey.value[0] !== zeroHash || pubkey.value[1] !== zeroHash)) {
      held.push("pubkey")
    }
  }

  const set = <V>(entries: ReadonlyArray<readonly [string, V | null]>): Record<string, V> | undefined => {
    const kept = Arr.filter(entries, (entry): entry is readonly [string, V] => entry[1] !== null)

    return kept.length === 0 ? undefined : Object.fromEntries(kept)
  }
  const changes: Records.Changes = {
    ...(set(texts) === undefined ? {} : { texts: set(texts) }),
    ...(set(addresses) === undefined ? {} : { addresses: set(addresses) }),
    ...(contentHash === null ? {} : { contentHash }),
    ...(abi === undefined ? {} : { abi: { contentType: abi[0], value: abi[1] } }),
    ...(set(interfaces) === undefined ? {} : { interfaces: set(interfaces) as Records.Changes["interfaces"] }),
    ...(set(data) === undefined ? {} : { data: set(data) as Records.Changes["data"] }),
    ...(nameRecord === null ? {} : { nameRecord })
  }

  return { changes, unreadable: [...unreadable, ...held], held }
})
