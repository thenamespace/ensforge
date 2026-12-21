import * as Arr from "effect/Array"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { bytesToHex, bytesToString, type Hex, hexToBytes, isHex, keccak256 } from "viem"
import { packetToBytes } from "viem/ens"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as InputError from "../../InputError.ts"
import { encodedLabel, invalidName, normalize } from "./normalize.ts"

/**
 * The DNS wire format of a name (RFC 1035), after normalizing it; labels over 255 bytes are encoded by their hash, as
 * the ENS contracts expect.
 *
 * @internal
 */
export const dnsEncode = (name: string, context?: EnsforgeError.Context): Result.Result<Hex, InputError.InputError> =>
  Result.map(normalize(name, context), (normalized) => bytesToHex(packetToBytes(normalized)))

/**
 * The name a DNS wire-format packet holds, labels as written. A label that text cannot carry is encoded by its hash,
 * `[labelhash]`, as ENS's contracts read it: one with a dot, which would read back as two labels, a bracket outside an
 * encoded label, or bytes that are not UTF-8. Fails on truncated packets and bytes after the root label.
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

    const raw = bytes.subarray(offset + 1, end)
    const label = bytesToString(raw)
    const unreadable = Str.includes(".")(label) || Str.includes("\uFFFD")(label)
      || (!encodedLabel.test(label) && (Str.includes("[")(label) || Str.includes("]")(label)))

    labels.push(unreadable ? `[${keccak256(raw).slice(2)}]` : label)
    offset = end
  }

  return invalid()
}
