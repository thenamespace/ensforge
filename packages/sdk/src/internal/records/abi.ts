import * as Effect from "effect/Effect"
import { type Abi, bytesToString, type Hex, hexToBytes } from "viem"

import type * as InputError from "../../InputError.ts"
import type * as Records from "../../Records.ts"

// zlib streams are deflate with a header: the platform's `DecompressionStream` reads them, so no zlib library ships.
const inflate = (bytes: Uint8Array): Promise<string> =>
  new Response(new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream("deflate"))).text()

const decodeBody = (
  contentType: bigint,
  bytes: Uint8Array
): Effect.Effect<Pick<Records.AbiRecord, "abi" | "uri">, InputError.InvalidRecordValue> => {
  switch (contentType) {
    case BigInt(1):
      return Effect.sync(() => ({ abi: JSON.parse(bytesToString(bytes)) as Abi, uri: null }))
    case BigInt(2):
      return Effect.promise(() => inflate(bytes)).pipe(
        Effect.map((json) => ({ abi: JSON.parse(json) as Abi, uri: null }))
      )
    case BigInt(4):
      // CBOR loads only for the records that need it.
      return Effect.promise(() => import("./cbor.ts")).pipe(
        Effect.flatMap(({ decode }) => Effect.fromResult(decode(bytes))),
        Effect.map((abi) => ({ abi: abi as Abi, uri: null }))
      )
    case BigInt(8):
      return Effect.succeed({ abi: null, uri: bytesToString(bytes) })
    default:
      return Effect.succeed({ abi: null, uri: null })
  }
}

/**
 * An ABI record (ENSIP-4) as the resolver returned it, decoded; `null` when the name has none. A payload that does not
 * decode keeps its raw bytes, with `abi` and `uri` null.
 *
 * @internal
 */
export const decodeAbiRecord = (contentType: bigint, data: Hex): Effect.Effect<Records.AbiRecord | null> => {
  if (contentType === BigInt(0) || data === "0x") return Effect.succeed(null)

  const raw = { contentType, data, abi: null, uri: null }

  return Effect.suspend(() => decodeBody(contentType, hexToBytes(data))).pipe(
    Effect.map((body) => ({ contentType, data, ...body })),
    // A malformed record is the resolver's data, not a failure of the read.
    Effect.catch(() => Effect.succeed(raw)),
    Effect.catchDefect(() => Effect.succeed(raw))
  )
}
