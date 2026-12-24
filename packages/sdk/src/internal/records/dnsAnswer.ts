import * as Abis from "@ensforge/contracts/Abis"
import * as Result from "effect/Result"
import {
  type Abi,
  decodeErrorResult,
  decodeFunctionData,
  decodeFunctionResult,
  encodeFunctionResult,
  getAddress,
  type Hex,
  hexToBytes,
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

  const decodedCall = Result.try((): {
    readonly functionName: string
    readonly args: ReadonlyArray<unknown> | undefined
  } => decodeFunctionData({ abi: profiles, data: call }))
  if (Result.isFailure(decodedCall)) return answer

  const { functionName, args } = decodedCall.success
  // The profile's result, or a known revert: kept as it is. Anything else is the raw value.
  const encoded = Result.isSuccess(Result.try(() =>
    decodeFunctionResult({
      abi: profiles,
      functionName,
      args: [...args ?? []],
      data: answer
    })
  )) || Result.isSuccess(Result.try(() => decodeErrorResult({ abi: Abis.shared.errors, data: answer })))
  if (encoded) return answer

  if (functionName === "text") {
    // Bytes that are not UTF-8 are no text, but the data of an error ENS's contracts do not declare.
    return Result.match(Result.try(() => new TextDecoder("utf-8", { fatal: true }).decode(hexToBytes(answer))), {
      onFailure: () => answer,
      onSuccess: (result) => encodeFunctionResult({ abi: Abis.shared.textResolver, functionName: "text", result })
    })
  }
  if (args?.length === 1) {
    return size(answer) === 20
      ? encodeFunctionResult({ abi: Abis.shared.addrResolver, functionName: "addr", result: getAddress(answer) })
      : answer
  }

  return encodeFunctionResult({ abi: Abis.shared.addressResolver, functionName: "addr", result: answer })
}

// The profiles a DNS name's TXT record answers. A plain `Abi`: the overloaded `addr` is told apart by its arguments.
const profiles: Abi = [...Abis.shared.textResolver, ...Abis.shared.addrResolver, ...Abis.shared.addressResolver]
