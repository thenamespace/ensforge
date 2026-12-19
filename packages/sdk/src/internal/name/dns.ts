import * as Arr from "effect/Array"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { bytesToHex, bytesToString, type Hex, hexToBytes, isHex } from "viem"
import { packetToBytes } from "viem/ens"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as InputError from "../../InputError.ts"
import { invalidName, normalize } from "./normalize.ts"

/**
 * The DNS wire format of a name (RFC 1035), after normalizing it; labels over 255 bytes are encoded by their hash, as
 * the ENS contracts expect.
 *
 * @internal
 */
export const dnsEncode = (name: string, context?: EnsforgeError.Context): Result.Result<Hex, InputError.InputError> =>
  Result.map(normalize(name, context), (normalized) => bytesToHex(packetToBytes(normalized)))

/**
 * The name a DNS wire-format packet holds, labels as written. Fails on truncated packets, bytes after the root label,
 * and labels containing a dot, which would read back as two labels.
 *
 * @internal
 */
export const dnsDecode = (data: Hex, context?: EnsforgeError.Context): Result.Result<string, InputError.InputError> => {
  const invalid = () => Result.fail(invalidName(data, { detail: "it is not a DNS-encoded name" }, context))
  if (!isHex(data)) return invalid()

  const bytes = hexToBytes(data)
  const labels: Array<string> = []
  let offset = 0
  while (offset < bytes.length) {
    const length = bytes[offset] ?? 0
    if (length === 0) return offset === bytes.length - 1 ? Result.succeed(Arr.join(labels, ".")) : invalid()

    const end = offset + 1 + length
    if (end > bytes.length) return invalid()

    const label = bytesToString(bytes.subarray(offset + 1, end))
    if (Str.includes(".")(label)) return invalid()

    labels.push(label)
    offset = end
  }

  return invalid()
}
