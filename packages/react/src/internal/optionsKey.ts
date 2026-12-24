import * as Name from "@ensforge/sdk/Name"
import * as Arr from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Rec from "effect/Record"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { isAddress } from "viem"

const isPlainObject = (u: unknown): u is Readonly<Record<string, unknown>> =>
  Predicate.isObject(u) && (Object.getPrototypeOf(u) === Object.prototype || Object.getPrototypeOf(u) === null)

// Names are keyed by their normalized form, so `Nick.eth` and `nick.eth` share one read. An invalid name stays as
// typed, so the read runs and fails on it.
const normalizedName = (name: unknown): unknown =>
  Predicate.isString(name) ? Result.getOrElse(Name.normalize(name), () => name) : name

// Plain JSON data: fields sorted, `undefined` fields, callbacks and `signal` dropped, bigints as `123n`.
const canonical = (value: unknown): unknown => {
  if (Predicate.isBigInt(value)) return `${value}n`
  if (Arr.isArray(value)) return Arr.map(value, canonical)
  if (!isPlainObject(value)) return value

  const fields = Arr.filter(
    Arr.sort(Rec.keys(value), Str.Order),
    (field) => field !== "signal" && value[field] !== undefined && !Predicate.isFunction(value[field])
  )

  return Rec.fromEntries(Arr.map(fields, (field) => [field, canonical(value[field])] as const))
}

/**
 * A stable string for a read's options: fields sorted; `undefined` fields, callbacks and `signal` dropped; the
 * top-level `name`, `names` and `parent` normalized; top-level addresses but `key` lowercased; bigints written as `123n`. Nested
 * fields are data (a text record called `name`), kept as given.
 *
 * @internal
 */
export const optionsKey = (options: unknown): string => {
  if (!isPlainObject(options)) return JSON.stringify(canonical(options ?? {}))

  const { name, names, parent } = options
  // A checksummed and a lowercase address share one read. `key` names a text record, whose case matters.
  const addresses = Arr.flatMap(
    Rec.toEntries(options),
    ([field, value]) =>
      field !== "key" && Predicate.isString(value) && isAddress(value, { strict: false })
        ? [[field, Str.toLowerCase(value)] as const]
        : []
  )

  return JSON.stringify(canonical({
    ...options,
    ...Rec.fromEntries(addresses),
    name: normalizedName(name),
    names: Arr.isArray(names) ? Arr.map(names, normalizedName) : names,
    parent: normalizedName(parent)
  }))
}
