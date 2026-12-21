import { Abis } from "@ensforge/contracts"
import type { Chain } from "devnet/effect"
import * as Effect from "effect/Effect"
import { type Address, encodeAbiParameters, encodeFunctionData, type Hex, namehash, toHex } from "viem"
import { packetToBytes } from "viem/ens"

/**
 * What ENSv2's Universal Resolver on `chain` answers for resolver call `data` on `name`, following CCIP-Read: the
 * resolver's answer as it returned it.
 *
 * @internal
 */
export const resolve = Effect.fnUntraced(function*(
  chain: Pick<Chain.Handle, "use"> & {
    readonly ensV2: { readonly universalResolver: { readonly address: Address } }
  },
  name: string,
  data: Hex
) {
  const [result] = yield* chain.use((client) =>
    client.readContract({
      address: chain.ensV2.universalResolver.address,
      abi: Abis.v2.universalResolver,
      functionName: "resolve",
      args: [toHex(packetToBytes(name)), data]
    })
  )

  return result
})

/**
 * The resolver call that reads text record `key` of `name`.
 *
 * @internal
 */
export const textCall = (name: string, key: string): Hex =>
  encodeFunctionData({ abi: Abis.shared.textResolver, functionName: "text", args: [namehash(name), key] })

/**
 * `value` as a resolver's `text` or `name` returns it.
 *
 * @internal
 */
export const encodedString = (value: string): Hex => encodeAbiParameters([{ type: "string" }], [value])
