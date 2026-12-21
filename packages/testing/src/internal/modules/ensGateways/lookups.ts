import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import {
  bytesToString,
  decodeFunctionData,
  encodeAbiParameters,
  encodePacked,
  type Hex,
  hexToBytes,
  isHex,
  keccak256
} from "viem"

import * as Accounts from "../../../Accounts.ts"

const HexString = Schema.String.pipe(Schema.refine((value): value is Hex => isHex(value)))

/**
 * An EIP-3668 request: the contract that reverted with `OffchainLookup`, and its call data.
 */
export const Lookup = Schema.Struct({ sender: HexString, data: HexString })

export type Lookup = typeof Lookup.Type

/**
 * The name a DNS wire-format name stands for, such as `resolve(name, data)`'s.
 */
export const dnsDecode = (name: Hex): string => {
  const bytes = hexToBytes(name)
  const labels: Array<string> = []
  for (let offset = 0; offset < bytes.length && bytes[offset] !== 0;) {
    const length = bytes[offset] ?? 0
    labels.push(bytesToString(bytes.slice(offset + 1, offset + 1 + length)))
    offset += length + 1
  }

  return labels.join(".")
}

/**
 * The ENSIP-10 `resolve(name, data)` a lookup carries: the queried name and the resolver call.
 */
export const resolveCall = (data: Hex): { readonly name: string; readonly data: Hex } => {
  const [name, call] = decodeFunctionData({ abi: Abis.shared.extendedResolver, data }).args

  return { name: dnsDecode(name), data: call }
}

/**
 * `result` signed as ENS's OffchainResolver checks it, and the families' resolvers with it:
 * `abi.encode(result, expires, signature)` over `keccak256(0x1900, sender, expires, keccak256(request),
 * keccak256(result))`, by `Accounts.gatewaySigner`.
 */
export const signed = (lookup: Lookup, result: Hex, expires: bigint): Effect.Effect<Hex> =>
  Effect.map(
    Effect.promise(() =>
      Accounts.gatewaySigner.sign({
        hash: keccak256(
          encodePacked(
            ["bytes2", "address", "uint64", "bytes32", "bytes32"],
            ["0x1900", lookup.sender, expires, keccak256(lookup.data), keccak256(result)]
          )
        )
      })
    ),
    (signature) =>
      encodeAbiParameters([{ type: "bytes" }, { type: "uint64" }, { type: "bytes" }], [result, expires, signature])
  )
