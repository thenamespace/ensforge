import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { bytesToHex, concatBytes, type Hex, hexToBytes, isHex, stringToBytes } from "viem"

import type * as ContentHash from "../../ContentHash.ts"
import type * as Ensforge from "../../Ensforge.ts"
import * as InputError from "../../InputError.ts"
import {
  type Cid,
  decodeCid,
  decodeVarint,
  encodeVarint,
  libp2pKey,
  makeCid,
  makeMultihash,
  type Multihash,
  parseCid,
  toV1
} from "./cid.ts"
import { base32, base36, base58btc, base64url } from "./multibase.ts"

// The multicodec code of each protocol (ENSIP-7), keyed by its URI scheme.
const codes = {
  ipfs: 0xe3,
  ipns: 0xe5,
  bzz: 0xe4,
  onion: 0x01bc,
  onion3: 0x01bd,
  sia: 0xb19910,
  ar: 0xb29910,
  adnl: 0xb69910,
  tonstorage: 0xb79910
} as const satisfies Readonly<Record<ContentHash.Protocol, number>>

const protocols = Arr.map(Object.keys(codes), (key) => key as ContentHash.Protocol)
const uriPattern = /^([a-z0-9]+):\/\/(.+)$/u
// Swarm's content codec, and the keccak-256 multihash code.
const swarmManifest = 0xfa
const keccak256 = 0x1b

const invalid = (input: unknown, reason?: InputError.InvalidContentHash) =>
  Result.fail(
    new InputError.InputError({
      reason: new InputError.InvalidContentHash({ input, detail: reason?.detail, cause: reason?.cause })
    })
  )

const fail = (input: string, detail: string) => Result.fail(new InputError.InvalidContentHash({ input, detail }))

// An IPNS name must be a key: a short identity multihash inlines a string, such as a DNSLink domain, and an ED25519
// key, the shortest key, is 36 bytes inlined (ens-app#849).
const isKey = (multihash: Multihash): boolean => multihash.code !== 0 || multihash.digest.length >= 36

// Base36 takes time quadratic in the length, and a resolver may answer with any length: 100 KB would block the thread
// for seconds. The longest keys, inlined RSA ones, are a few hundred bytes.
const base36Cid = (cid: Cid): Result.Result<string, InputError.InvalidContentHash> =>
  cid.bytes.length > 1024
    ? Result.fail(
      new InputError.InvalidContentHash({
        input: `${bytesToHex(cid.bytes.subarray(0, 32))}…`,
        detail: "an IPNS key is at most 1 KB"
      })
    )
    : Result.succeed(`k${base36.encode(cid.bytes)}`)

const encodeValue = (
  protocol: ContentHash.Protocol,
  value: string
): Result.Result<Uint8Array, InputError.InvalidContentHash> => {
  switch (protocol) {
    case "ipfs":
      return Result.map(parseCid(value), (cid) => toV1(cid).bytes)
    case "ipns": {
      const multihash = Result.orElse(
        Result.map(parseCid(value), (cid) => cid.multihash),
        // A legacy name: base58btc without a multibase prefix, its first two bytes dropped.
        () => Result.map(base58btc.decode(value), (bytes) => makeMultihash(0, bytes.subarray(2)))
      )

      return Result.flatMap(multihash, (multihash) =>
        isKey(multihash)
          ? Result.succeed(makeCid(libp2pKey, multihash).bytes)
          : fail(value, "an IPNS name must be a libp2p key, such as an ED25519 public key"))
    }
    case "bzz": {
      const hex = Str.startsWith("0x")(value) ? value : `0x${value}`

      return isHex(hex) && hex.length % 2 === 0
        ? Result.succeed(makeCid(swarmManifest, makeMultihash(keccak256, hexToBytes(hex))).bytes)
        : fail(value, "a Swarm hash is whole bytes of hex")
    }
    case "onion":
    case "onion3":
      return Result.succeed(stringToBytes(value))
    case "sia":
    case "ar":
      return base64url.decode(value)
    case "adnl":
    case "tonstorage":
      return /^[0-9a-f]{64}$/iu.test(value)
        ? Result.succeed(hexToBytes(`0x${value}`))
        : fail(value, "a TON address is 32 bytes of hex")
  }
}

const decodeValue = (
  protocol: ContentHash.Protocol,
  bytes: Uint8Array
): Result.Result<string, InputError.InvalidContentHash> => {
  switch (protocol) {
    case "ipfs":
      return Result.flatMap(decodeCid(bytes), (decoded) => {
        const cid = toV1(decoded)

        return cid.code === libp2pKey ? base36Cid(cid) : Result.succeed(`b${base32.encode(cid.bytes)}`)
      })
    case "ipns":
      return Result.flatMap(decodeCid(bytes), (decoded) => {
        const cid = toV1(decoded)

        // A record that inlines a name instead of a key, as old records do, reads as that name.
        return isKey(cid.multihash)
          ? base36Cid(cid)
          : Result.succeed(String.fromCodePoint(...cid.multihash.digest))
      })
    case "bzz":
      return Result.map(decodeCid(bytes), (cid) => bytesToHex(cid.multihash.digest).slice(2))
    case "onion":
    case "onion3":
      // content-hash drops a leading byte order mark; viem's `bytesToString` keeps it.
      return Result.succeed(new TextDecoder().decode(bytes))
    case "sia":
    case "ar":
      return Result.succeed(base64url.encode(bytes))
    case "adnl":
    case "tonstorage":
      return bytes.length === 32
        ? Result.succeed(bytesToHex(bytes).slice(2))
        : fail(bytesToHex(bytes), "a TON address is 32 bytes")
  }
}

/**
 * The content-hash record (ENSIP-7) of a URI such as `ipfs://<cid>`.
 *
 * @internal
 */
export const encode = (uri: string): Result.Result<Hex, InputError.InputError> => {
  const match = uriPattern.exec(uri)
  const protocol = Option.getOrUndefined(Arr.findFirst(protocols, (candidate) => candidate === match?.[1]))
  if (match === null || protocol === undefined) return invalid(uri)

  return Result.match(encodeValue(protocol, match[2] ?? ""), {
    onFailure: (reason) => invalid(uri, reason),
    onSuccess: (value) => Result.succeed(bytesToHex(concatBytes([encodeVarint(codes[protocol]), value])))
  })
}

/**
 * The URI a content-hash record encodes; `null` for an empty record.
 *
 * @internal
 */
export const decode = (data: Hex): Result.Result<ContentHash.Decoded | null, InputError.InputError> => {
  if (data === "0x") return Result.succeed(null)

  const decoded = Result.gen(function*() {
    if (!isHex(data) || data.length % 2 !== 0) return yield* fail(data, "a content hash is whole bytes of hex")

    const bytes = hexToBytes(data)
    const [code, length] = yield* decodeVarint(bytes, 0)
    const protocol = Option.getOrUndefined(Arr.findFirst(protocols, (candidate) => codes[candidate] === code))
    if (protocol === undefined) return yield* fail(data, `unknown protocol code ${code}`)

    const value = yield* decodeValue(protocol, bytes.subarray(length))

    return { protocol, value, uri: `${protocol}://${value}` }
  })

  return Result.mapError(decoded, (reason) =>
    new InputError.InputError({
      reason: new InputError.InvalidContentHash({ input: data, detail: reason.detail, cause: reason.cause })
    }))
}

/**
 * An HTTP URL for a content URI through the gateways; other URIs come back as they are.
 *
 * @internal
 */
export const toGatewayUrl = (uri: string, gateways: Ensforge.Ensforge.Config["gateways"]): string => {
  const match = uriPattern.exec(uri)
  const prefix = match?.[1] === "ipfs"
    ? `${gateways.ipfs}/ipfs/`
    : match?.[1] === "ipns"
    ? `${gateways.ipfs}/ipns/`
    : match?.[1] === "bzz"
    ? `${gateways.swarm}/bzz/`
    : match?.[1] === "ar"
    ? `${gateways.arweave}/`
    : undefined

  return prefix === undefined ? uri : `${prefix}${match?.[2] ?? ""}`
}
