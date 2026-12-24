import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { nonZero } from "../address.ts"
import { plannedOf } from "../name/load.ts"
import type { Parts } from "../name/parts.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import type { L2Location } from "./l2State.ts"

/**
 * The resolver of a name on its L2 (`reader` is on that chain): the one its registry records (Basenames, Linea
 * Names) or an earlier write of the same send sets, the registry itself (Celonames, Durin), or the chain's shared
 * NamePublicResolver (Namespace).
 *
 * @internal
 */
export const l2ResolverOf = (
  reader: Reader,
  location: L2Location,
  parts: Parts
): Effect.Effect<Address | null, EnsforgeError.EnsforgeError> => {
  const namespaces = reader.ens.deployment.namespaces ?? {}

  switch (location.id) {
    case "basenames":
    case "linea": {
      const registry = namespaces[location.id]?.contracts.registry
      if (registry === undefined) return Effect.succeed(null)

      return Effect.flatMap(
        plannedOf(reader, parts),
        (planned) =>
          planned.resolver !== undefined ? Effect.succeed(nonZero(planned.resolver)) : readContract(reader, {
            address: registry,
            abi: Abis.v1.ensRegistry,
            functionName: "resolver",
            args: [parts.node],
            contractKind: "registry"
          }).pipe(Effect.map(nonZero))
      )
    }
    case "celonames":
    case "durin":
      return Effect.succeed(location.registry)
    case "namespace":
      return Effect.succeed(namespaces.namespace?.chains[location.chainId]?.publicResolver ?? null)
  }
}
