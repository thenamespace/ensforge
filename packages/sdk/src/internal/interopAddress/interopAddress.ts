import * as Result from "effect/Result"
import { bytesToHex, concatBytes, getAddress, type Hex, hexToBytes, isAddress, isHex } from "viem"

import * as InputError from "../../InputError.ts"
import type * as InteropAddress from "../../InteropAddress.ts"

// ERC-7930 version 1, and the CAIP-350 chain type of `eip155`.
const version = 1
const evmChainType = 0
// The longest EVM chain reference whose chain id is still an exact `number`.
const maxChainReferenceBytes = 7

const invalid = (input: unknown, detail: string) =>
  Result.fail(new InputError.InputError({ reason: new InputError.InvalidInteropAddress({ input, detail }) }))

// A big-endian unsigned integer in the fewest bytes (CAIP-350's `eip155` profile).
const chainReferenceOf = (chainId: number): Uint8Array => {
  const hex = chainId.toString(16)

  return hexToBytes(`0x${hex.length % 2 === 0 ? hex : `0${hex}`}`)
}

const serialize = (chainType: number, chainReference: Uint8Array, address: Uint8Array): Hex =>
  bytesToHex(
    concatBytes([
      Uint8Array.of(0, version, chainType >> 8, chainType & 0xff, chainReference.length),
      chainReference,
      Uint8Array.of(address.length),
      address
    ])
  )

const encodeEvm = (input: InteropAddress.Input.Evm): Result.Result<Hex, InputError.InputError> => {
  const { address, chainId } = input
  if ((chainId === undefined || chainId === null) && (address === undefined || address === null)) {
    return invalid(input, "pass a `chainId`, an `address` or both")
  }
  if (chainId !== undefined && chainId !== null && (!Number.isSafeInteger(chainId) || chainId < 1)) {
    return invalid(chainId, "a chain id is a positive safe integer")
  }
  if (address !== undefined && address !== null && !isAddress(address)) {
    return invalid(address, "an EVM address is 20 bytes of hex, checksummed when mixed-case")
  }

  return Result.succeed(serialize(
    evmChainType,
    chainId === undefined || chainId === null ? new Uint8Array() : chainReferenceOf(chainId),
    address === undefined || address === null ? new Uint8Array() : hexToBytes(address)
  ))
}

const encodeOther = (input: InteropAddress.Input.Other): Result.Result<Hex, InputError.InputError> => {
  const { address, chainReference, chainType } = input
  if (!Number.isInteger(chainType) || chainType < 1 || chainType > 0xffff) {
    return invalid(chainType, "a chain type is 2 bytes, and EVM chains (0) take `chainId` and `address`")
  }
  for (const [field, value] of [["chainReference", chainReference], ["address", address]] as const) {
    if (value !== undefined && value !== null && (!isHex(value) || value.length % 2 !== 0 || value.length > 512)) {
      return invalid(value, `\`${field}\` is at most 255 bytes of hex`)
    }
  }
  const reference = chainReference === undefined || chainReference === null ? "0x" : chainReference
  const target = address === undefined || address === null ? "0x" : address
  if (reference === "0x" && target === "0x") return invalid(input, "pass a `chainReference`, an `address` or both")

  return Result.succeed(serialize(chainType, hexToBytes(reference), hexToBytes(target)))
}

/** @internal */
export const encode = (input: InteropAddress.Input): Result.Result<Hex, InputError.InputError> =>
  "chainType" in input ? encodeOther(input) : encodeEvm(input)

const decodeEvm = (
  data: string,
  chainReference: Uint8Array,
  address: Uint8Array
): Result.Result<InteropAddress.Evm, InputError.InputError> => {
  if (chainReference.length > 0 && chainReference[0] === 0) {
    return invalid(data, "an EVM chain reference has no leading zero bytes")
  }
  if (address.length !== 0 && address.length !== 20) return invalid(data, "an EVM address is 20 bytes")
  const chainId = chainReference.length === 0
    ? null
    : chainReference.reduce((total, byte) => total * 256 + byte, 0)
  if (chainReference.length > maxChainReferenceBytes || (chainId !== null && !Number.isSafeInteger(chainId))) {
    return invalid(data, "the chain id is larger than `Number.MAX_SAFE_INTEGER`")
  }

  return Result.succeed({
    _tag: "Evm",
    chainId,
    address: address.length === 0 ? null : getAddress(bytesToHex(address))
  })
}

/** @internal */
export const decode = (data: string): Result.Result<InteropAddress.InteropAddress, InputError.InputError> => {
  if (!isHex(data) || data.length % 2 !== 0) return invalid(data, "an interoperable address is whole bytes of hex")

  const bytes = hexToBytes(data)
  if (bytes.length < 6) return invalid(data, "it is shorter than the 6 bytes of its fixed fields")
  if (bytes[0] !== 0 || bytes[1] !== version) return invalid(data, "only ERC-7930 version 1 (`0x0001`) is known")

  const chainType = (bytes[2] << 8) | bytes[3]
  const referenceEnd = 5 + bytes[4]
  if (bytes.length < referenceEnd + 1) return invalid(data, "it ends inside its chain reference")
  const addressEnd = referenceEnd + 1 + bytes[referenceEnd]
  if (bytes.length !== addressEnd) {
    return invalid(data, bytes.length < addressEnd ? "it ends inside its address" : "it has bytes after its address")
  }

  const chainReference = bytes.subarray(5, referenceEnd)
  const address = bytes.subarray(referenceEnd + 1, addressEnd)
  if (chainReference.length === 0 && address.length === 0) {
    return invalid(data, "it has neither a chain reference nor an address")
  }
  if (chainType === evmChainType) return decodeEvm(data, chainReference, address)

  return Result.succeed({
    _tag: "Other",
    chainType,
    chainReference: chainReference.length === 0 ? null : bytesToHex(chainReference),
    address: address.length === 0 ? null : bytesToHex(address)
  })
}
