import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import {
  type Abi,
  type Address,
  encodeFunctionData,
  getAddress,
  type Hex,
  isAddress,
  isHex,
  stringToHex,
  toHex,
  zeroAddress,
  zeroHash
} from "viem"

import type * as EnsforgeError from "../../../EnsforgeError.ts"
import * as InputError from "../../../InputError.ts"
import type * as Plan from "../../../Plan.ts"
import type * as Records from "../../../Records.ts"
import * as CoinType from "../../coinType/coinType.ts"
import type { Parts } from "../../name/parts.ts"

/**
 * How a resolver's setters key a name: by `node` (PublicResolver, PublicResolverV2) or by DNS-encoded `name`
 * (PermissionedResolver, and any resolver declaring `IAddressSetter`).
 *
 * @internal
 */
export type Keying = "node" | "name"

/**
 * What `recordCalls` writes besides the records: `clear` first, and the ABI content types a deletion without a
 * content type clears (read from the resolver; JSON alone when none are given).
 *
 * @internal
 */
export interface CallOptions {
  readonly keying: Keying
  readonly clear?: boolean | undefined
  readonly abiContentTypes?: ReadonlyArray<bigint> | undefined
}

const ethCoinType = BigInt(60)
const abiContentTypes: ReadonlyArray<bigint> = [BigInt(1), BigInt(2), BigInt(4), BigInt(8)]
const decimal = /^\d+$/u

const invalidValue = (context: EnsforgeError.Context, record: string, input: unknown, detail: string) =>
  new InputError.InputError({ reason: new InputError.InvalidRecordValue({ input, record, detail }), ...context })

/**
 * The coin types of `addresses` keys: decimal coin types or coin symbols (`"btc"`). Symbols and non-EVM codecs load
 * only when a key needs them.
 *
 * @internal
 */
export const coinTypesOf = Effect.fnUntraced(function*(
  addresses: Readonly<Record<string, string | null>>,
  context: EnsforgeError.Context
): Effect.fn.Return<ReadonlyArray<readonly [bigint, string | null]>, InputError.InputError> {
  const entries = Object.entries(addresses)
  const registry = entries.some(([key]) => !decimal.test(key) || !CoinType.isEvm(BigInt(key)))
    ? yield* Effect.promise(() => import("../../coinType/registry.ts"))
    : undefined

  return yield* Effect.forEach(entries, ([key, value]) =>
    Effect.fromResult(
      Result.map(
        decimal.test(key)
          ? Result.succeed(BigInt(key))
          : registry?.fromInput(key, context) ?? CoinType.invalidCoinType(key, context),
        (coinType) => [coinType, value] as const
      )
    ))
})

// An ENSIP-4 ABI record's bytes: JSON (1), zlib-compressed JSON (2), CBOR (4), a URI (8), or hex as given.
const abiBytes = (
  contentType: bigint,
  value: Abi | string,
  context: EnsforgeError.Context
): Effect.Effect<Hex, InputError.InputError> => {
  if (Predicate.isString(value)) return Effect.succeed(isHex(value) ? value : stringToHex(value))

  const json = JSON.stringify(value)
  switch (contentType) {
    case BigInt(2):
      // zlib is deflate with a header: the platform's `CompressionStream` writes it, so no zlib library ships.
      return Effect.promise(() =>
        new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer()
      ).pipe(Effect.map((buffer) => toHex(new Uint8Array(buffer))))
    case BigInt(4):
      return Effect.promise(() => import("../cbor.ts")).pipe(
        Effect.flatMap(({ encode }) => Effect.fromResult(encode(value))),
        Effect.mapError((reason) => new InputError.InputError({ reason, ...context })),
        Effect.map(toHex)
      )
    default:
      return Effect.succeed(stringToHex(json))
  }
}

/**
 * Encodes the setter calls of `changes` for `parts`, in order: `clear`, texts, addresses, content hash, ABI, public
 * key, name, interfaces, data. `null` deletes a record. Fails with `InputError` for a value that is not valid:
 * `InvalidCoinType`, `InvalidAddress`, `InvalidContentHash` or `InvalidRecordValue`.
 *
 * **Details**
 *
 * - A PermissionedResolver clears by linking the name to record 0, which detaches it from its records; a clear with
 *   nothing else then writes an empty `description`, so the name gets a record of its own instead of reading the
 *   resolver's default record.
 * - ENSv1 resolvers store ETH as 20 bytes and revert on empty bytes: deleting ETH there writes the zero address.
 *
 * @internal
 */
export const recordCalls = Effect.fnUntraced(function*(
  parts: Parts,
  changes: Records.Changes,
  options: CallOptions,
  context: EnsforgeError.Context
): Effect.fn.Return<ReadonlyArray<Hex>, InputError.InputError> {
  const byName = options.keying === "name"
  const node = parts.node
  const dns = parts.dns
  const calls: Array<Hex> = []

  if (options.clear === true) {
    calls.push(
      byName
        ? encodeFunctionData({
          abi: Abis.v2.permissionedResolver,
          functionName: "linkToRecord",
          args: [dns, BigInt(0)]
        })
        : encodeFunctionData({ abi: Abis.v1.publicResolver, functionName: "clearRecords", args: [node] })
    )
  }

  for (const [key, value] of Object.entries(changes.texts ?? {})) {
    calls.push(
      byName
        ? encodeFunctionData({
          abi: Abis.v2.permissionedResolver,
          functionName: "setText",
          args: [dns, key, value ?? ""]
        })
        : encodeFunctionData({ abi: Abis.v1.publicResolver, functionName: "setText", args: [node, key, value ?? ""] })
    )
  }

  const coins = yield* coinTypesOf(changes.addresses ?? {}, context)
  // Each non-EVM coin loads only its own codec.
  const nonEvm = coins.flatMap(([coinType, value]) => value !== null && !CoinType.isEvm(coinType) ? [coinType] : [])
  const coders = nonEvm.length === 0
    ? new Map<bigint, CoinType.Coder | undefined>()
    : yield* Effect.flatMap(
      Effect.promise(() => import("../../coinType/coders.ts")),
      (Coders) => Coders.loadCoders(nonEvm)
    )
  for (const [coinType, value] of coins) {
    const bytes = value !== null
      ? yield* Effect.fromResult(CoinType.encodeAddress(coinType, value, coders.get(coinType), context))
      : !byName && coinType === ethCoinType
      ? zeroAddress
      : "0x"
    calls.push(
      byName
        ? encodeFunctionData({
          abi: Abis.v2.permissionedResolver,
          functionName: "setAddress",
          args: [dns, coinType, bytes]
        })
        : encodeFunctionData({ abi: Abis.v1.publicResolver, functionName: "setAddr", args: [node, coinType, bytes] })
    )
  }

  if (changes.contentHash !== undefined) {
    const hash = changes.contentHash === null ? "0x" : yield* Effect.flatMap(
      Effect.promise(() => import("../../contentHash/contentHash.ts")),
      (ContentHash) =>
        Effect.fromResult(ContentHash.encode(changes.contentHash ?? "")).pipe(
          Effect.mapError((error) => new InputError.InputError({ reason: error.reason, ...context }))
        )
    )
    calls.push(
      byName
        ? encodeFunctionData({ abi: Abis.v2.permissionedResolver, functionName: "setContenthash", args: [dns, hash] })
        : encodeFunctionData({ abi: Abis.v1.publicResolver, functionName: "setContenthash", args: [node, hash] })
    )
  }

  if (changes.abi !== undefined) {
    const { value } = changes.abi
    const contentType = changes.abi.contentType ?? BigInt(1)
    const uri = Predicate.isString(value) && !isHex(value)
    if (!abiContentTypes.includes(contentType)) {
      return yield* invalidValue(
        context,
        "abi",
        contentType,
        "the content type is 1 (JSON), 2 (zlib), 4 (CBOR) or 8 (URI)"
      )
    }
    if (contentType === BigInt(8) ? value !== null && !Predicate.isString(value) : uri) {
      return yield* invalidValue(
        context,
        "abi",
        value,
        contentType === BigInt(8)
          ? "a URI ABI record (content type 8) takes the URI as a string"
          : "only a URI ABI record (content type 8) takes a string; pass the ABI or hex bytes"
      )
    }

    // Deleting without a content type clears every type the resolver holds.
    const types = value === null && changes.abi.contentType === undefined && options.abiContentTypes !== undefined
        && options.abiContentTypes.length > 0
      ? options.abiContentTypes
      : [contentType]
    for (const type of types) {
      const data = value === null ? "0x" : yield* abiBytes(type, value, context)
      calls.push(
        byName
          ? encodeFunctionData({ abi: Abis.v2.permissionedResolver, functionName: "setABI", args: [dns, type, data] })
          : encodeFunctionData({ abi: Abis.v1.publicResolver, functionName: "setABI", args: [node, type, data] })
      )
    }
  }

  // PermissionedResolvers store no public keys; the planner refuses them before encoding.
  if (changes.pubkey !== undefined && !byName) {
    const { x, y } = changes.pubkey ?? { x: zeroHash, y: zeroHash }
    if (!isHex(x) || !isHex(y) || x.length !== 66 || y.length !== 66) {
      return yield* invalidValue(context, "pubkey", changes.pubkey, "x and y are 32 bytes of hex each")
    }
    calls.push(encodeFunctionData({ abi: Abis.v1.publicResolver, functionName: "setPubkey", args: [node, x, y] }))
  }

  if (changes.nameRecord !== undefined) {
    const value = changes.nameRecord ?? ""
    calls.push(
      byName
        ? encodeFunctionData({ abi: Abis.v2.permissionedResolver, functionName: "setName", args: [dns, value] })
        : encodeFunctionData({ abi: Abis.v1.publicResolver, functionName: "setName", args: [node, value] })
    )
  }

  for (const [id, implementer] of Object.entries(changes.interfaces ?? {})) {
    if (!isHex(id) || id.length !== 10) {
      return yield* invalidValue(context, "interfaces", id, "an interface ID is 4 bytes of hex")
    }
    if (implementer !== null && !isAddress(implementer)) {
      return yield* new InputError.InputError({
        reason: new InputError.InvalidAddress({ input: implementer, detail: `the implementer of ${id}` }),
        ...context
      })
    }

    const address: Address = implementer === null ? zeroAddress : getAddress(implementer)
    calls.push(
      byName
        ? encodeFunctionData({
          abi: Abis.v2.permissionedResolver,
          functionName: "setInterface",
          args: [dns, id, address]
        })
        : encodeFunctionData({ abi: Abis.v1.publicResolver, functionName: "setInterface", args: [node, id, address] })
    )
  }

  for (const [key, value] of Object.entries(changes.data ?? {})) {
    if (value !== null && !isHex(value)) return yield* invalidValue(context, `data ${key}`, value, "data is hex bytes")

    calls.push(
      byName
        ? encodeFunctionData({
          abi: Abis.v2.permissionedResolver,
          functionName: "setData",
          args: [dns, key, value ?? "0x"]
        })
        // ENSv1's PublicResolver predates data records (ENSIP-24); PublicResolverV2 has the node-keyed setter.
        : encodeFunctionData({ abi: Abis.v2.publicResolver, functionName: "setData", args: [node, key, value ?? "0x"] })
    )
  }

  if (options.clear === true && byName && calls.length === 1) {
    calls.push(
      encodeFunctionData({ abi: Abis.v2.permissionedResolver, functionName: "setText", args: [dns, "description", ""] })
    )
  }

  return calls
})

/**
 * One call on the resolver: the setter itself, or a `multicall` of several.
 *
 * @internal
 */
export const resolverCall = (resolver: Address, calls: ReadonlyArray<Hex>): Plan.Call => ({
  to: resolver,
  data: calls.length === 1 && calls[0] !== undefined
    ? calls[0]
    : encodeFunctionData({ abi: Abis.shared.multicallResolver, functionName: "multicall", args: [calls] }),
  value: BigInt(0)
})
