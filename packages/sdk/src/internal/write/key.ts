import * as Arr from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Rec from "effect/Record"
import * as Str from "effect/String"
import { bytesToHex } from "viem"

import type * as Write from "../../Write.ts"
import { definitionOf } from "./write.ts"

// Plain data in a fixed shape: fields sorted, `undefined` fields and functions dropped, bigints as `123n` and bytes as
// hex, so equal options have one JSON form whatever their field order.
const canonical = (value: unknown): unknown => {
  if (Predicate.isBigInt(value)) return `${value}n`
  if (Predicate.isUint8Array(value)) return bytesToHex(value)
  if (Arr.isArray(value)) return Arr.map(value, canonical)
  if (!Predicate.isObject(value) || Predicate.isFunction(value)) return value

  const record = value as Readonly<Record<string, unknown>>
  const fields = Arr.filter(
    Arr.sort(Rec.keys(record), Str.Order),
    (field) => record[field] !== undefined && !Predicate.isFunction(record[field])
  )

  return Rec.fromEntries(Arr.map(fields, (field) => [field, canonical(record[field])] as const))
}

/**
 * The key of a write: its operation and its options in canonical JSON.
 *
 * @internal
 */
export const keyOf = (write: Write.Write.Any): string =>
  `${write.operation}:${JSON.stringify(canonical(definitionOf(write).options) ?? null)}`
