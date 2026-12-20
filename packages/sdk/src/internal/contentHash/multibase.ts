import * as Arr from "effect/Array"
import * as Base64Url from "effect/encoding/Base64Url"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Str from "effect/String"

import * as InputError from "../../InputError.ts"

// The multibase encodings content hashes use, without their prefix character. Decoding accepts what multiformats 14
// accepts: base32 and base36 ignore case, and base64url takes trailing padding but only canonical trailing bits.

/** @internal */
export interface Base {
  readonly encode: (bytes: Uint8Array) => string
  readonly decode: (text: string) => Result.Result<Uint8Array, InputError.InvalidContentHash>
}

const invalid = (text: string, detail: string) =>
  Result.fail(new InputError.InvalidContentHash({ input: text, detail }))

const digitsOf = (alphabet: string, caseInsensitive: boolean): ReadonlyMap<string, number> =>
  new Map(
    Arr.flatMap(Arr.fromIterable(alphabet), (char, index) =>
      caseInsensitive
        ? [[Str.toLowerCase(char), index] as const, [Str.toUpperCase(char), index] as const]
        : [[char, index] as const])
  )

// base-x: leading zero bytes are leading zero digits, and the rest is one big-endian number.
const baseX = (name: string, alphabet: string, caseInsensitive: boolean): Base => {
  const digits = digitsOf(alphabet, caseInsensitive)
  const radix = BigInt(alphabet.length)
  const byte = BigInt(256)
  const none = BigInt(0)
  const zero = alphabet.charAt(0)

  return {
    encode: (bytes) => {
      const leading = Option.getOrElse(Arr.findFirstIndex(bytes, (value) => value !== 0), () => bytes.length)
      let number = Arr.reduce(bytes.subarray(leading), none, (total, value) => total * byte + BigInt(value))
      let text = ""
      while (number > none) {
        text = alphabet.charAt(Number(number % radix)) + text
        number /= radix
      }

      return zero.repeat(leading) + text
    },
    decode: (text) => {
      const leading = Option.getOrElse(Arr.findFirstIndex(text, (char) => char !== zero), () => text.length)
      let number = none
      for (const char of text.slice(leading)) {
        const digit = digits.get(char)
        if (digit === undefined) return invalid(text, `non-${name} character`)
        number = number * radix + BigInt(digit)
      }

      const rest: Array<number> = []
      while (number > none) {
        rest.unshift(Number(number % byte))
        number /= byte
      }
      const bytes = new Uint8Array(leading + rest.length)
      bytes.set(rest, leading)

      return Result.succeed(bytes)
    }
  }
}

/** @internal */
export const base58btc: Base = baseX("base58btc", "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz", false)

/** @internal */
export const base36: Base = baseX("base36", "0123456789abcdefghijklmnopqrstuvwxyz", true)

const base32Digits = digitsOf("abcdefghijklmnopqrstuvwxyz234567", true)

/**
 * RFC 4648 base32, lowercase and unpadded.
 *
 * @internal
 */
export const base32: Base = {
  encode: (bytes) => {
    const alphabet = "abcdefghijklmnopqrstuvwxyz234567"
    let text = ""
    let bits = 0
    let buffer = 0
    for (const value of bytes) {
      buffer = (buffer << 8) | value
      bits += 8
      while (bits > 5) {
        bits -= 5
        text += alphabet.charAt(31 & (buffer >> bits))
      }
    }

    return bits === 0 ? text : text + alphabet.charAt(31 & (buffer << (5 - bits)))
  },
  decode: (text) => {
    const end = text.length - (/=*$/u.exec(text)?.[0].length ?? 0)
    const bytes = new Uint8Array(Math.floor((end * 5) / 8))
    let bits = 0
    let buffer = 0
    let written = 0
    for (const char of text.slice(0, end)) {
      const digit = base32Digits.get(char)
      if (digit === undefined) return invalid(text, "non-base32 character")
      buffer = (buffer << 5) | digit
      bits += 5
      if (bits >= 8) {
        bits -= 8
        bytes[written++] = 0xff & (buffer >> bits)
      }
    }
    if (bits >= 5 || (0xff & (buffer << (8 - bits))) !== 0) return invalid(text, "unexpected end of data")

    return Result.succeed(bytes)
  }
}

/**
 * RFC 4648 base64url, unpadded.
 *
 * @internal
 */
export const base64url: Base = {
  encode: Base64Url.encode,
  decode: (text) => {
    const unpadded = Str.replace(/=+$/u, "")(text)

    // Effect's decoder takes any trailing bits; the canonical encoding is the one that encodes back to the input.
    return Result.flatMap(
      Result.mapError(
        Base64Url.decode(unpadded),
        (error) => new InputError.InvalidContentHash({ input: text, cause: error })
      ),
      (bytes) => Base64Url.encode(bytes) === unpadded ? Result.succeed(bytes) : invalid(text, "unexpected end of data")
    )
  }
}
