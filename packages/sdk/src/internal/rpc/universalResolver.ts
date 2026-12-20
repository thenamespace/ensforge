import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, decodeFunctionResult, encodeFunctionData, type Hex, zeroAddress } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import { fromViem } from "../errors/fromViem.ts"
import type { Parts } from "../name/parts.ts"
import { call, readContract } from "./readContract.ts"
import type { Reader } from "./reader.ts"

/**
 * The public Universal Resolver of the client's deployment: the same proxy in ENSv1 and ENSv2.
 *
 * @internal
 */
export const universalResolverOf = (reader: Reader): Address => {
  const { v1, v2 } = reader.ens.deployment
  const address = v2?.contracts.universalResolver ?? v1?.contracts.universalResolver
  // `Deployments.issues` requires one protocol, and each has a Universal Resolver.
  if (address === undefined) throw new Error("ensforge: the deployment has no Universal Resolver")

  return address
}

/**
 * What a resolver answered through the Universal Resolver.
 *
 * @internal
 */
export interface Resolved {
  /** The ABI-encoded answer of the resolver call. */
  readonly data: Hex
  /** The resolver that answered. */
  readonly resolver: Address
}

/**
 * ENSIP-10 resolution through the Universal Resolver: finds the resolver of a name, wildcards included, and calls it
 * with `data`, following CCIP-Read unless the client or `ccipRead: false` turns it off.
 *
 * @internal
 */
export const resolve = (
  reader: Reader,
  parts: Pick<Parts, "dns">,
  data: Hex,
  options: { readonly ccipRead?: boolean | undefined } = {}
): Effect.Effect<Resolved, EnsforgeError.EnsforgeError> => {
  const universalResolver = universalResolverOf(reader)
  const context = { ...reader.context, contract: universalResolver, functionName: "resolve" }
  const gateways = reader.gatewayUrls

  return call(reader, {
    to: universalResolver,
    ccipRead: options.ccipRead,
    data: gateways === undefined
      ? encodeFunctionData({ abi: Abis.v2.universalResolver, functionName: "resolve", args: [parts.dns, data] })
      : encodeFunctionData({
        abi: Abis.v2.universalResolver,
        functionName: "resolveWithGateways",
        args: [parts.dns, data, gateways]
      })
  }).pipe(
    Effect.mapError((failure) => fromViem(failure.cause, context, "resolver")),
    Effect.flatMap((answer) => {
      // `resolve` always returns data: none means no code at the read block, such as a block before deployment.
      if (answer === undefined || answer === "0x") {
        return Effect.fail(
          new ConfigError.ConfigError({
            reason: new ConfigError.ContractNotDeployed({ address: universalResolver }),
            ...context
          })
        )
      }

      const [result, resolver] = decodeFunctionResult({
        abi: Abis.v2.universalResolver,
        functionName: "resolve",
        data: answer
      })

      return Effect.succeed({ data: result, resolver })
    })
  )
}

/**
 * The resolver the Universal Resolver reads a name from.
 *
 * @internal
 */
export interface FoundResolver {
  readonly address: Address
  /** Whether it is set on an ancestor: an ENSIP-10 wildcard. */
  readonly inherited: boolean
  /** The name it is set on: the name itself, or the ancestor that holds it. */
  readonly level: string
}

/**
 * The resolver the Universal Resolver reads a name from, or `null` when there is none.
 *
 * **Gotchas**
 *
 * - Never a write target: for names still on ENSv1, ENSv2's Universal Resolver returns the read-only ENSv1 bridge.
 *
 * @internal
 */
export const findResolver = (
  reader: Reader,
  parts: Pick<Parts, "name" | "dns">
): Effect.Effect<FoundResolver | null, EnsforgeError.EnsforgeError> =>
  readContract(reader, {
    address: universalResolverOf(reader),
    abi: Abis.v2.universalResolver,
    functionName: "findResolver",
    args: [parts.dns]
  }).pipe(Effect.map(([address, , offset]) => {
    if (address === zeroAddress) return null

    // `offset` is where the level starts in the DNS encoding: count label bytes to find it. The encoding writes a
    // label over 255 bytes as its encoded labelhash, 66 bytes.
    const labels = parts.name.split(".")
    let position = BigInt(0)
    let level = parts.name
    for (const [index, label] of labels.entries()) {
      if (position === offset) {
        level = labels.slice(index).join(".")
        break
      }
      const size = new TextEncoder().encode(label).length
      position += BigInt((size > 255 ? 66 : size) + 1)
    }

    return { address, inherited: offset !== BigInt(0), level }
  }))
