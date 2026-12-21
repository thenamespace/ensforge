import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, isAddressEqual } from "viem"
import { namehash } from "viem/ens"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { isOneOf, nonZero } from "../address.ts"
import { levelsOf } from "../name/parts.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import type { FoundResolver } from "../rpc/universalResolver.ts"

/**
 * Whether `resolver` is the ENSv1 bridge (`ENSV1Resolver`), which ENSv2 sends names still on ENSv1 to.
 *
 * @internal
 */
export const isEnsV1Bridge = (reader: Reader, resolver: Address): boolean => {
  const bridge = reader.ens.deployment.v2?.migration.ensV1Resolver

  return bridge !== undefined && isAddressEqual(resolver, bridge)
}

/**
 * Whether ENSv2 resolution ending at `resolver` reads ENSv1: the ENSv1 bridge, or a DNS TLD resolver, which reads the
 * ENSv1 registry for DNS names imported there.
 *
 * @internal
 */
export const readsEnsV1 = (reader: Reader, resolver: Address): boolean => {
  const v2 = reader.ens.deployment.v2

  return isOneOf(resolver, [v2?.migration.ensV1Resolver, v2?.dns?.tldResolver, v2?.dns?.legacyTldResolver])
}

/**
 * The ENSv1 resolver the ENSv1 bridge resolves a normalized name with: the name's own in the ENSv1 registry, or its
 * nearest ancestor's; `null` when none has one. All levels are read in one batched round. ENSv2's resolver (set on
 * `eth` after the launch) counts as unset: it sends the name back to ENSv2.
 *
 * @internal
 */
export const behindEnsV1Bridge = (
  reader: Reader,
  name: string
): Effect.Effect<FoundResolver | null, EnsforgeError.EnsforgeError> => {
  const registry = reader.ens.deployment.v1?.contracts.registry
  if (registry === undefined) return Effect.succeed(null)

  const loop = reader.ens.deployment.v2?.contracts.ensV2Resolver
  const levels = levelsOf(name)

  return Effect.forEach(
    levels,
    (level) =>
      readContract(reader, {
        address: registry,
        abi: Abis.v1.ensRegistry,
        functionName: "resolver",
        args: [namehash(level)],
        contractKind: "registry"
      }),
    { concurrency: "unbounded" }
  ).pipe(Effect.map((resolvers) => {
    const index = resolvers.findIndex((resolver) =>
      nonZero(resolver) !== null && (loop === undefined || !isAddressEqual(loop, resolver))
    )
    const address = resolvers[index]

    return address === undefined ? null : { address, inherited: index > 0, level: levels[index] ?? name }
  }))
}

/**
 * The resolver resolution reaches for a normalized name, from what `findResolver` returned: that resolver, or the
 * ENSv1 resolver behind the ENSv1 bridge. A parent's resolver serves the name only as an ENSIP-10 extended resolver,
 * which the caller checks.
 *
 * @internal
 */
export const servingResolver = (
  reader: Reader,
  name: string,
  found: FoundResolver | null
): Effect.Effect<FoundResolver | null, EnsforgeError.EnsforgeError> =>
  found !== null && isEnsV1Bridge(reader, found.address) ? behindEnsV1Bridge(reader, name) : Effect.succeed(found)
