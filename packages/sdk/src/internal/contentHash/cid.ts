import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import { bytesToHex, concatBytes } from "viem"

import * as InputError from "../../InputError.ts"
import { base32, base36, base58btc } from "./multibase.ts"

// CIDs (multiformats): unsigned varints, multihashes and CID versions 0 and 1, read and written as multiformats 14
// does, and failing where it throws.

/**
 * A multihash: the hash function's multicodec code, then the digest.
 *
 * @internal
 */
export interface Multihash {
  readonly code: number
  readonly digest: Uint8Array
  readonly bytes: Uint8Array
}

/**
 * A CID. Version 0 is a bare sha2-256 multihash of dag-pb content; version 1 prefixes the version and content codec.
 *
 * @internal
 */
export interface Cid {
  readonly version: 0 | 1
  readonly code: number
  readonly multihash: Multihash
  readonly bytes: Uint8Array
}

const invalid = (input: Uint8Array | string, detail: string) =>
  Result.fail(
    new InputError.InvalidContentHash({ input: Predicate.isString(input) ? input : bytesToHex(input), detail })
  )

/** @internal */
export const dagPb = 0x70

/** @internal */
export const libp2pKey = 0x72

/**
 * An unsigned varint (LEB128).
 *
 * @internal
 */
export const encodeVarint = (value: number): Uint8Array => {
  const bytes: Array<number> = []
  let rest = value
  // Past 31 bits the bitwise operators no longer apply, so the high part divides instead.
  while (rest >= 2 ** 31) {
    bytes.push((rest & 0xff) | 0x80)
    rest /= 128
  }
  while (rest & ~0x7f) {
    bytes.push((rest & 0xff) | 0x80)
    rest >>>= 7
  }
  bytes.push(rest | 0)

  return Uint8Array.from(bytes)
}

/**
 * The varint at `offset`, and how many bytes it takes. Fails for a truncated, overlong or non-minimal varint.
 *
 * @internal
 */
export const decodeVarint = (
  bytes: Uint8Array,
  offset: number
): Result.Result<readonly [value: number, length: number], InputError.InvalidContentHash> => {
  let value = 0
  let length = 0
  let byte = 0x80
  while (byte >= 0x80) {
    if (offset + length >= bytes.length) return invalid(bytes, "truncated varint")
    byte = bytes[offset + length] ?? 0
    // Past 28 bits the bitwise operators no longer apply.
    value += length < 4 ? (byte & 0x7f) << (7 * length) : (byte & 0x7f) * 2 ** (7 * length)
    length++
  }

  if (length > 9) return invalid(bytes, "varint too long")
  if (length > 1 && byte === 0) return invalid(bytes, "varint not minimally encoded")

  return Result.succeed([value, length])
}

/**
 * The multihash of a digest.
 *
 * @internal
 */
export const makeMultihash = (code: number, digest: Uint8Array): Multihash => ({
  code,
  digest,
  bytes: concatBytes([encodeVarint(code), encodeVarint(digest.length), digest])
})

/**
 * A version 1 CID.
 *
 * @internal
 */
export const makeCid = (code: number, multihash: Multihash): Cid => ({
  version: 1,
  code,
  multihash,
  bytes: concatBytes([encodeVarint(1), encodeVarint(code), multihash.bytes])
})

/**
 * The CID that `bytes` hold, all of them.
 *
 * @internal
 */
export const decodeCid = (bytes: Uint8Array): Result.Result<Cid, InputError.InvalidContentHash> =>
  Result.gen(function*() {
    let offset = 0
    const next = () =>
      Result.map(decodeVarint(bytes, offset), ([value, length]) => {
        offset += length

        return value
      })

    const first = yield* next()
    // A version 0 CID is a bare multihash, so it starts with the sha2-256 code (18).
    if (first !== 18 && first !== 1) return yield* invalid(bytes, `invalid CID version ${first}`)

    if (first === 18) offset = 0
    const code = first === 18 ? dagPb : yield* next()
    const prefixSize = offset
    const hashCode = yield* next()
    const digestSize = yield* next()
    const size = offset + digestSize
    if (bytes.length !== size) return yield* invalid(bytes, "incorrect CID length")

    const multihashBytes = bytes.subarray(prefixSize, size)
    const multihash = { code: hashCode, digest: multihashBytes.subarray(offset - prefixSize), bytes: multihashBytes }

    return first === 18 ? { version: 0, code, multihash, bytes } as const : makeCid(code, multihash)
  })

/**
 * The CID a string spells: version 0 in bare base58btc (`Qm…`), version 1 in base58btc (`z`), base32 (`b`) or base36
 * (`k`).
 *
 * @internal
 */
export const parseCid = (text: string): Result.Result<Cid, InputError.InvalidContentHash> => {
  const prefix = text.charAt(0)
  const bytes = prefix === "Q"
    ? base58btc.decode(text)
    : prefix === "z"
    ? base58btc.decode(text.slice(1))
    : prefix === "b"
    ? base32.decode(text.slice(1))
    : prefix === "k"
    ? base36.decode(text.slice(1))
    : invalid(text, "a CID is base32, base36 or base58btc encoded")

  return Result.flatMap(Result.flatMap(bytes, decodeCid), (cid) =>
    cid.version === 0 && prefix !== "Q"
      ? invalid(text, "a version 0 CID has no multibase prefix")
      : Result.succeed(cid))
}

/**
 * The version 1 form of a CID.
 *
 * @internal
 */
export const toV1 = (cid: Cid): Cid =>
  cid.version === 1 ? cid : makeCid(cid.code, makeMultihash(cid.multihash.code, cid.multihash.digest))
