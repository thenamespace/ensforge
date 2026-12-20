import * as Abis from "@ensforge/contracts/Abis"
import {
  type Abi,
  decodeErrorResult,
  decodeFunctionData,
  decodeFunctionResult,
  encodeFunctionResult,
  getAddress,
  type Hex,
  hexToString,
  size
} from "viem"

/**
 * A DNS resolver's answer to a record call, ABI-encoded as the profile returns it.
 *
 * **Details**
 *
 * ENS's ExtendedDNSResolver on mainnet answers the values of a name's `ENS1` TXT record unencoded: an address as its
 * bytes and a text as its UTF-8 bytes. Newer DNS resolvers ABI-encode them. An answer that decodes as the profile's
 * result is kept; an unencoded `text`, `addr(bytes32)` or `addr(bytes32,uint256)` answer is encoded. Other answers
 * are returned as they are.
 *
 * @internal
 */
export const encodeDnsAnswer = (call: Hex, answer: Hex): Hex => {
  if (answer === "0x") return answer

  let decoded: { readonly functionName: string; readonly args: ReadonlyArray<unknown> | undefined }
  try {
    decoded = decodeFunctionData({ abi: profiles, data: call })
  } catch {
    return answer
  }

  try {
    decodeFunctionResult({
      abi: profiles,
      functionName: decoded.functionName,
      args: [...decoded.args ?? []],
      data: answer
    })

    return answer
  } catch {
    // Not the profile's result: revert data or the raw value.
  }

  try {
    decodeErrorResult({ abi: Abis.shared.errors, data: answer })

    return answer
  } catch {
    // Not a known error: the raw value.
  }

  if (decoded.functionName === "text") {
    return encodeFunctionResult({ abi: Abis.shared.textResolver, functionName: "text", result: hexToString(answer) })
  }
  if (decoded.args?.length === 1) {
    return size(answer) === 20
      ? encodeFunctionResult({ abi: Abis.shared.addrResolver, functionName: "addr", result: getAddress(answer) })
      : answer
  }

  return encodeFunctionResult({ abi: Abis.shared.addressResolver, functionName: "addr", result: answer })
}

// The profiles a DNS name's TXT record answers. A plain `Abi`: the overloaded `addr` is told apart by its arguments.
const profiles: Abi = [...Abis.shared.textResolver, ...Abis.shared.addrResolver, ...Abis.shared.addressResolver]
