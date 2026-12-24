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

// viem encodes odd-length hex as other bytes than the caller wrote.
const isBytes = (value: string): value is Hex => isHex(value) && value.length % 2 === 0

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

  const coins = new Map<bigint, string | null>()
  for (const [key, value] of entries) {
    const input = decimal.test(key) ? BigInt(key) : key
    // Without a registry every key is an EVM coin type.
    const coinType = registry === undefined
      ? BigInt(key)
      : yield* Effect.fromResult(registry.fromInput(input, context))
    // `eth` and `60` are one record: which value wins would depend on the order of the object's keys.
    if (coins.has(coinType) && coins.get(coinType) !== value) {
      return yield* invalidValue(context, "addresses", key, `coin type ${coinType} is given twice, with two values`)
    }

    coins.set(coinType, value)
  }

  return [...coins]
})

// An ENSIP-4 ABI record's bytes: JSON (1), zlib-compressed JSON (2), CBOR (4), a URI (8), or hex as given.
const abiBytes = (
  contentType: bigint,
  value: Abi | string,
  context: EnsforgeError.Context
): Effect.Effect<Hex, InputError.InputError> => {
  if (Predicate.isString(value)) {
    return !isHex(value)
      ? Effect.succeed(stringToHex(value))
      : isBytes(value)
      ? Effect.succeed(value)
      : Effect.fail(invalidValue(context, "abi", value, "hex is whole bytes"))
  }

  const encoded = Result.try(() => JSON.stringify(value))
  if (Result.isFailure(encoded)) return Effect.fail(invalidValue(context, "abi", value, "the ABI is not JSON"))

  const json = encoded.success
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
 * The values of `Changes`, checked and encoded as the resolver's setters take them. `null` deletes a record.
 *
 * @internal
 */
export interface EncodedChanges {
  readonly texts: ReadonlyArray<readonly [key: string, value: string | null]>
  readonly addresses: ReadonlyArray<readonly [coinType: bigint, bytes: Hex | null]>
  readonly contentHash: Hex | null | undefined
  /** `contentType` is `undefined` for a deletion of every content type the resolver holds. */
  readonly abi: { readonly contentType: bigint | undefined; readonly data: Hex | null } | undefined
  readonly pubkey: { readonly x: Hex; readonly y: Hex } | null | undefined
  readonly nameRecord: string | null | undefined
  readonly interfaces: ReadonlyArray<readonly [id: Hex, implementer: Address | null]>
  readonly data: ReadonlyArray<readonly [key: string, value: Hex | null]>
}

/**
 * Checks and encodes the values of `changes`: every check a record write runs before it reads the chain. Fails with
 * `InputError`: `InvalidCoinType`, `InvalidAddress`, `InvalidContentHash` or `InvalidRecordValue`.
 *
 * @internal
 */
export const encodeChanges = Effect.fnUntraced(function*(
  changes: Records.Changes,
  context: EnsforgeError.Context
): Effect.fn.Return<EncodedChanges, InputError.InputError> {
  const coins = yield* coinTypesOf(changes.addresses ?? {}, context)
  // Each non-EVM coin loads only its own codec.
  const nonEvm = coins.flatMap(([coinType, value]) => value !== null && !CoinType.isEvm(coinType) ? [coinType] : [])
  const coders = nonEvm.length === 0
    ? new Map<bigint, CoinType.Coder | undefined>()
    : yield* Effect.flatMap(
      Effect.promise(() => import("../../coinType/coders.ts")),
      (Coders) => Coders.loadCoders(nonEvm)
    )
  const addresses = yield* Effect.forEach(
    coins,
    ([coinType, value]): Effect.Effect<readonly [bigint, Hex | null], InputError.InputError> =>
      value === null
        ? Effect.succeed([coinType, null] as const)
        : Effect.map(
          Effect.fromResult(CoinType.encodeAddress(coinType, value, coders.get(coinType), context)),
          (bytes) => [coinType, bytes] as const
        )
  )

  const contentHash = changes.contentHash === undefined || changes.contentHash === null
    ? changes.contentHash
    : yield* Effect.flatMap(
      Effect.promise(() => import("../../contentHash/contentHash.ts")),
      (ContentHash) =>
        Effect.fromResult(ContentHash.encode(changes.contentHash ?? "")).pipe(
          Effect.mapError((error) => new InputError.InputError({ reason: error.reason, ...context }))
        )
    )

  let abi: EncodedChanges["abi"]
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

    abi = value === null
      ? { contentType: changes.abi.contentType, data: null }
      : { contentType, data: yield* abiBytes(contentType, value, context) }
  }

  if (changes.pubkey !== undefined && changes.pubkey !== null) {
    const { x, y } = changes.pubkey
    if (!isHex(x) || !isHex(y) || x.length !== 66 || y.length !== 66) {
      return yield* invalidValue(context, "pubkey", changes.pubkey, "x and y are 32 bytes of hex each")
    }
  }

  const interfaces: Array<readonly [Hex, Address | null]> = []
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

    interfaces.push([id, implementer === null ? null : getAddress(implementer)])
  }

  const data: Array<readonly [string, Hex | null]> = []
  for (const [key, value] of Object.entries(changes.data ?? {})) {
    if (value !== null && !isBytes(value)) {
      return yield* invalidValue(context, `data ${key}`, value, "data is whole bytes of hex")
    }

    data.push([key, value])
  }

  return {
    texts: Object.entries(changes.texts ?? {}),
    addresses,
    contentHash,
    abi,
    pubkey: changes.pubkey,
    nameRecord: changes.nameRecord,
    interfaces,
    data
  }
})

/**
 * Encodes the setter calls of `changes` for `parts`, in order: `clear`, texts, addresses, content hash, ABI, public
 * key, name, interfaces, data. `null` deletes a record. Fails with `InputError` for a value that is not valid, as
 * `encodeChanges` does.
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
  const encoded = yield* encodeChanges(changes, context)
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

  for (const [key, value] of encoded.texts) {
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

  for (const [coinType, value] of encoded.addresses) {
    const bytes = value ?? (!byName && coinType === ethCoinType ? zeroAddress : "0x")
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

  if (encoded.contentHash !== undefined) {
    const hash = encoded.contentHash ?? "0x"
    calls.push(
      byName
        ? encodeFunctionData({ abi: Abis.v2.permissionedResolver, functionName: "setContenthash", args: [dns, hash] })
        : encodeFunctionData({ abi: Abis.v1.publicResolver, functionName: "setContenthash", args: [node, hash] })
    )
  }

  if (encoded.abi !== undefined) {
    const { contentType, data } = encoded.abi
    // Deleting without a content type clears every type the resolver holds.
    const types = contentType === undefined && options.abiContentTypes !== undefined
        && options.abiContentTypes.length > 0
      ? options.abiContentTypes
      : [contentType ?? BigInt(1)]
    for (const type of types) {
      const bytes = data ?? "0x"
      calls.push(
        byName
          ? encodeFunctionData({ abi: Abis.v2.permissionedResolver, functionName: "setABI", args: [dns, type, bytes] })
          : encodeFunctionData({ abi: Abis.v1.publicResolver, functionName: "setABI", args: [node, type, bytes] })
      )
    }
  }

  // PermissionedResolvers store no public keys; the planner refuses them before encoding.
  if (encoded.pubkey !== undefined && !byName) {
    const { x, y } = encoded.pubkey ?? { x: zeroHash, y: zeroHash }
    calls.push(encodeFunctionData({ abi: Abis.v1.publicResolver, functionName: "setPubkey", args: [node, x, y] }))
  }

  if (encoded.nameRecord !== undefined) {
    const value = encoded.nameRecord ?? ""
    calls.push(
      byName
        ? encodeFunctionData({ abi: Abis.v2.permissionedResolver, functionName: "setName", args: [dns, value] })
        : encodeFunctionData({ abi: Abis.v1.publicResolver, functionName: "setName", args: [node, value] })
    )
  }

  for (const [id, implementer] of encoded.interfaces) {
    const address = implementer ?? zeroAddress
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

  for (const [key, value] of encoded.data) {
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
