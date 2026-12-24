import * as Arr from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Rec from "effect/Record"
import * as Schema from "effect/Schema"
import * as SchemaTransformation from "effect/SchemaTransformation"
import { bytesToHex, hexToBytes, isHex } from "viem"

import type * as Read from "../Read.ts"

// ensforge values hold bigints and bytes, which JSON lacks: they travel as tagged objects.
const bigintTag = "~bigint"
const bytesTag = "~bytes"
// An object with a field named like a tag, such as a text record someone called `~bigint`, travels as its entries.
const objectTag = "~object"

const toJson = (value: unknown): Schema.Json => {
  if (Predicate.isBigInt(value)) return { [bigintTag]: `${value}` }
  if (value instanceof Uint8Array) return { [bytesTag]: bytesToHex(value) }
  if (value instanceof Date) return value.toISOString()
  if (Arr.isArray(value)) return Arr.map(value, toJson)
  if (Predicate.isObject(value)) {
    const fields = Arr.filter(Rec.toEntries(value), ([, field]) => field !== undefined)
    const entries = Arr.map(fields, ([field, item]) => [field, toJson(item)] as const)

    return Arr.some(fields, ([field]) => field === bigintTag || field === bytesTag || field === objectTag)
      ? { [objectTag]: entries }
      : Rec.fromEntries(entries)
  }

  // Other primitives pass through; encoding checks them against `Schema.Json`.
  return value as Schema.Json
}

const fromJson = (value: unknown): unknown => {
  if (Arr.isArray(value)) return Arr.map(value, fromJson)
  if (!Predicate.isObject(value)) return value

  const entries = value[objectTag]
  if (Arr.isArray(entries)) {
    return Rec.fromEntries(
      Arr.map(entries as ReadonlyArray<readonly [string, unknown]>, ([field, item]) => [field, fromJson(item)])
    )
  }
  const bigint = value[bigintTag]
  if (Predicate.isString(bigint)) return BigInt(bigint)
  const bytes = value[bytesTag]
  if (Predicate.isString(bytes) && isHex(bytes)) return hexToBytes(bytes)

  return Rec.fromEntries(Arr.map(Rec.toEntries(value), ([field, item]) => [field, fromJson(item)] as const))
}

// Any ensforge value as JSON, for reads without a schema of their own.
const Value = Schema.Json.pipe(
  Schema.decodeTo(Schema.Unknown, SchemaTransformation.transform({ decode: fromJson, encode: toJson }))
)

// Results decoded from server-rendered state, until a read replaces them.
const hydrated = new WeakSet<AsyncResult.AsyncResult<unknown, unknown>>()

/**
 * Whether a read's result came from the server through hydration.
 *
 * @internal
 */
export const isHydrated = (result: AsyncResult.AsyncResult<unknown, unknown>): boolean => hydrated.has(result)

const results = new WeakMap<Read.Read.Any, Schema.Codec<AsyncResult.AsyncResult<unknown, unknown>, Schema.Json>>()

/**
 * A read's results as JSON: its own `schema` for values, else a codec that keeps bigints and bytes. Only successes are
 * sent: failures read again in the browser, so errors never cross the server boundary. Decoded results are marked
 * for `isHydrated`.
 *
 * @internal
 */
export const resultSchema = (
  read: Read.Read.Any
): Schema.Codec<AsyncResult.AsyncResult<unknown, unknown>, Schema.Json> => {
  const existing = results.get(read)
  if (existing !== undefined) return existing

  const schema = AsyncResult.Schema({ success: read.schema ?? Value }).pipe(
    // To `Unknown`: decoding to the result's own type would rebuild the result and lose the mark.
    Schema.decodeTo(
      Schema.Unknown,
      SchemaTransformation.transform({
        decode: (result: AsyncResult.AsyncResult<unknown>): unknown => {
          hydrated.add(result)

          return result
        },
        // Only results reach this schema, so the `Unknown` side is always an AsyncResult.
        encode: (result: unknown) => result as AsyncResult.AsyncResult<unknown>
      })
    )
  ) as unknown as Schema.Codec<AsyncResult.AsyncResult<unknown, unknown>, Schema.Json>
  results.set(read, schema)

  return schema
}
