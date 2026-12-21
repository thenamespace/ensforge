import * as Arr from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import { bytesToHex, concatBytes, stringToBytes } from "viem"

import * as InputError from "../../InputError.ts"

// CBOR (RFC 8949) for the JSON values ABI records hold (ENSIP-4, content type 4): maps with string keys, arrays,
// strings, numbers, booleans, null and undefined. It writes what cborg 6 writes with its defaults: the shortest head,
// integers up to 2^53 as integers, other numbers as the smallest float that holds them, and map keys sorted by length
// then bytes. It reads what cborg reads for these values, indefinite-length arrays and maps included, and refuses
// byte strings, tags, simple values and integers outside the safe range.

const scratch = new DataView(new ArrayBuffer(8))
const maxDepth = 64
const textDecoder = new TextDecoder("utf-8", { ignoreBOM: true })

const unsupported = (input: unknown, detail: string) =>
  Result.fail(new InputError.InvalidRecordValue({ input, record: "ABI", detail }))

const head = (major: number, value: number): Uint8Array => {
  const type = major << 5
  if (value < 24) return Uint8Array.of(type | value)
  if (value < 0x100) return Uint8Array.of(type | 24, value)
  if (value < 0x1_0000) return Uint8Array.of(type | 25, value >> 8, value & 0xff)

  const bytes = new Uint8Array(value < 0x1_0000_0000 ? 5 : 9)
  const view = new DataView(bytes.buffer)
  if (value < 0x1_0000_0000) {
    bytes[0] = type | 26
    view.setUint32(1, value)
  } else {
    bytes[0] = type | 27
    view.setUint32(1, Math.floor(value / 0x1_0000_0000))
    view.setUint32(5, value >>> 0)
  }

  return bytes
}

// cborg's half-precision conversion, not IEEE's: it keeps only the top bit of a subnormal half's significand, so such
// values fall through to single precision as they do in cborg.
const toHalf = (value: number): number => {
  if (value === Infinity) return 0x7c00
  if (value === -Infinity) return 0xfc00
  if (Number.isNaN(value)) return 0x7e00

  scratch.setFloat32(0, value)
  const bits = scratch.getUint32(0)
  const sign = (bits >>> 16) & 0x8000
  const exponent = (bits & 0x7f80_0000) >> 23
  const mantissa = bits & 0x7f_ffff
  if (exponent === 0xff) return 0x7c00
  if (exponent === 0) return sign | (mantissa >> 13)

  const logical = exponent - 127
  if (logical < -24) return 0
  if (logical < -14) return sign | (1 << (24 + logical))

  return (sign | ((logical + 15) << 10) | (mantissa >> 13)) & 0xffff
}

const fromHalf = (half: number): number => {
  const exponent = (half >> 10) & 0x1f
  const mantissa = half & 0x3ff
  const magnitude = exponent === 0
    ? mantissa * 2 ** -24
    : exponent !== 31
    ? (mantissa + 1024) * 2 ** (exponent - 25)
    : mantissa === 0
    ? Infinity
    : NaN

  return half & 0x8000 ? -magnitude : magnitude
}

const float = (value: number): Uint8Array => {
  const half = toHalf(value)
  if (Number.isNaN(value) || fromHalf(half) === value) return Uint8Array.of(0xf9, half >> 8, half & 0xff)

  const single = Math.fround(value) === value
  const bytes = new Uint8Array(single ? 5 : 9)
  const view = new DataView(bytes.buffer)
  bytes[0] = single ? 0xfa : 0xfb
  if (single) view.setFloat32(1, value)
  else view.setFloat64(1, value)

  return bytes
}

const byLengthThenBytes = (left: Uint8Array, right: Uint8Array): number => {
  if (left.length !== right.length) return left.length - right.length

  const index = left.findIndex((byte, at) => byte !== right[at])

  return index === -1 ? 0 : (left[index] ?? 0) - (right[index] ?? 0)
}

/**
 * The CBOR encoding of a JSON value. Fails with `InvalidRecordValue` for a value JSON has no type for, such as a
 * bigint, a function, a `Map` or a byte array.
 *
 * @internal
 */
export const encode = (value: unknown): Result.Result<Uint8Array, InputError.InvalidRecordValue> => {
  const item = (current: unknown): Result.Result<Uint8Array, InputError.InvalidRecordValue> => {
    if (current === null) return Result.succeed(Uint8Array.of(0xf6))
    if (current === undefined) return Result.succeed(Uint8Array.of(0xf7))
    if (Predicate.isBoolean(current)) return Result.succeed(Uint8Array.of(current ? 0xf5 : 0xf4))
    if (Predicate.isNumber(current)) {
      if (!Number.isSafeInteger(current)) return Result.succeed(float(current))

      return Result.succeed(current >= 0 ? head(0, current) : head(1, -1 - current))
    }
    if (Predicate.isString(current)) {
      const bytes = stringToBytes(current)

      return Result.succeed(concatBytes([head(3, bytes.length), bytes]))
    }
    if (Array.isArray(current)) {
      return Result.map(
        Result.all(Arr.map(Arr.fromIterable(current as Iterable<unknown>), item)),
        (items) => concatBytes([head(4, items.length), ...items])
      )
    }
    if (Object.prototype.toString.call(current) !== "[object Object]") {
      return unsupported(current, "CBOR holds only JSON values")
    }

    const entries = Arr.map(Object.entries(current), ([key, entry]) => [stringToBytes(key), entry] as const)

    return Result.map(
      Result.all(
        Arr.map(
          entries.sort(([left], [right]) => byLengthThenBytes(left, right)),
          ([key, entry]) => Result.map(item(entry), (bytes) => concatBytes([head(3, key.length), key, bytes]))
        )
      ),
      (pairs) => concatBytes([head(5, pairs.length), ...pairs])
    )
  }

  return item(value)
}

/**
 * The JSON value CBOR bytes hold, all of them. Fails with `InvalidRecordValue` for bytes that are not one well-formed
 * item, or that hold something JSON has no type for.
 *
 * @internal
 */
export const decode = (bytes: Uint8Array): Result.Result<unknown, InputError.InvalidRecordValue> => {
  let offset = 0
  const invalid = (detail: string) => unsupported(bytesToHex(bytes), detail)

  const take = (length: number): Result.Result<DataView, InputError.InvalidRecordValue> => {
    if (bytes.length - offset < length) return invalid("not enough data")

    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, length)
    offset += length

    return Result.succeed(view)
  }

  const argument = (minor: number): Result.Result<number, InputError.InvalidRecordValue> => {
    if (minor < 24) return Result.succeed(minor)
    if (minor === 24) return Result.map(take(1), (view) => view.getUint8(0))
    if (minor === 25) return Result.map(take(2), (view) => view.getUint16(0))
    if (minor === 26) return Result.map(take(4), (view) => view.getUint32(0))
    if (minor !== 27) return invalid(`invalid minor ${minor}`)

    return Result.flatMap(take(8), (view) => {
      const value = view.getUint32(0) * 0x1_0000_0000 + view.getUint32(4)

      return Number.isSafeInteger(value) ? Result.succeed(value) : invalid("integer outside the safe range")
    })
  }

  const isBreak = () => bytes[offset] === 0xff

  const item = (depth: number): Result.Result<unknown, InputError.InvalidRecordValue> =>
    Result.gen(function*() {
      // Each level of nesting is a call: a record nested deeper than ABIs are would overflow the stack (ensjs 5.1
      // stops at the same depth).
      if (depth > maxDepth) return yield* invalid(`nested deeper than ${maxDepth} levels`)

      const initial = bytes[offset]
      if (initial === undefined) return yield* invalid("not enough data")
      offset++

      const major = initial >> 5
      const minor = initial & 0x1f
      switch (major) {
        case 0:
          return yield* argument(minor)
        case 1: {
          const value = -1 - (yield* argument(minor))

          return Number.isSafeInteger(value) ? value : yield* invalid("integer outside the safe range")
        }
        case 3: {
          if (minor === 31) return yield* invalid("indefinite-length strings are not supported")
          const view = yield* take(yield* argument(minor))

          return textDecoder.decode(view)
        }
        case 4: {
          const items: Array<unknown> = []
          const indefinite = minor === 31
          const length = indefinite ? 0 : yield* argument(minor)
          for (;;) {
            if (indefinite ? isBreak() : items.length === length) break
            items.push(yield* item(depth + 1))
          }
          if (indefinite) yield* take(1)

          return items
        }
        case 5: {
          const map: Record<string, unknown> = {}
          const indefinite = minor === 31
          const length = indefinite ? 0 : yield* argument(minor)
          for (let count = 0;; count++) {
            if (indefinite ? isBreak() : count === length) break
            const key = yield* item(depth + 1)
            if (!Predicate.isString(key)) return yield* invalid("map keys must be strings")
            // An own `__proto__` key, as `JSON.parse` makes it, not the prototype.
            Object.defineProperty(map, key, {
              value: yield* item(depth + 1),
              configurable: true,
              enumerable: true,
              writable: true
            })
          }
          if (indefinite) yield* take(1)

          return map
        }
        case 7:
          switch (minor) {
            case 20:
              return false
            case 21:
              return true
            case 22:
              return null
            case 23:
              return undefined
            case 25:
              return fromHalf((yield* take(2)).getUint16(0))
            case 26:
              return (yield* take(4)).getFloat32(0)
            case 27:
              return (yield* take(8)).getFloat64(0)
            case 31:
              return yield* invalid("unexpected break")
            default:
              return yield* invalid("simple values are not supported")
          }
        default:
          // Byte strings (2) and tags (6) have no JSON value.
          return yield* invalid(`major type ${major} is not supported`)
      }
    })

  return Result.flatMap(item(0), (value) => offset === bytes.length ? Result.succeed(value) : invalid("trailing bytes"))
}
