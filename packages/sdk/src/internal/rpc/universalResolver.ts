import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type { Parts } from "../name/parts.ts"
import { readContract } from "./readContract.ts"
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

    // `offset` is where the level starts in the DNS encoding: count label bytes to find it.
    const labels = parts.name.split(".")
    let position = BigInt(0)
    let level = parts.name
    for (const [index, label] of labels.entries()) {
      if (position === offset) {
        level = labels.slice(index).join(".")
        break
      }
      position += BigInt(new TextEncoder().encode(label).length + 1)
    }

    return { address, inherited: offset !== BigInt(0), level }
  }))
