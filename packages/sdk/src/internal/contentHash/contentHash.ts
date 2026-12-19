import {
  type Codec,
  decode as decodeContentHash,
  encode as encodeContentHash,
  getCodec
} from "@ensdomains/content-hash"
import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import type { Hex } from "viem"

import type * as ContentHash from "../../ContentHash.ts"
import type * as Ensforge from "../../Ensforge.ts"
import * as InputError from "../../InputError.ts"

// The URI scheme of each protocol, and the codec content-hash names it by.
const codecs = {
  ipfs: "ipfs",
  ipns: "ipns",
  bzz: "swarm",
  onion: "onion",
  onion3: "onion3",
  sia: "skynet",
  ar: "arweave"
} as const satisfies Readonly<Record<ContentHash.Protocol, Codec>>

const protocols = Arr.map(Object.keys(codecs), (key) => key as ContentHash.Protocol)
const uriPattern = /^([a-z0-9]+):\/\/(.+)$/u

const invalid = (input: unknown, cause?: unknown) =>
  Result.fail(new InputError.InputError({ reason: new InputError.InvalidContentHash({ input, cause }) }))

/**
 * The content-hash record (ENSIP-7) of a URI such as `ipfs://<cid>`.
 *
 * @internal
 */
export const encode = (uri: string): Result.Result<Hex, InputError.InputError> => {
  const match = uriPattern.exec(uri)
  const protocol = Option.getOrUndefined(Arr.findFirst(protocols, (candidate) => candidate === match?.[1]))
  if (match === null || protocol === undefined) return invalid(uri)

  try {
    return Result.succeed<Hex>(`0x${encodeContentHash(codecs[protocol], match[2] ?? "")}`)
  } catch (cause) {
    return invalid(uri, cause)
  }
}

/**
 * The URI a content-hash record encodes; `null` for an empty record.
 *
 * @internal
 */
export const decode = (data: Hex): Result.Result<ContentHash.Decoded | null, InputError.InputError> => {
  if (data === "0x") return Result.succeed(null)

  try {
    const codec = getCodec(Str.slice(2)(data))
    const protocol = Option.getOrUndefined(Arr.findFirst(protocols, (candidate) => codecs[candidate] === codec))
    if (protocol === undefined) return invalid(data)

    const value = decodeContentHash(Str.slice(2)(data))

    return Result.succeed({ protocol, value, uri: `${protocol}://${value}` })
  } catch (cause) {
    return invalid(data, cause)
  }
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
