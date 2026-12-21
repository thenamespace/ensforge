import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, hexToBigInt } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as NameError from "../../NameError.ts"
import { nonZero, sameAddress } from "../address.ts"
import type { Loaded } from "../name/load.ts"
import { l2LocationOf } from "../name/location.ts"
import { l2ResolverOf } from "../namespace/l2Resolver.ts"
import { resolverOwner } from "../permission/facts.ts"
import { describe, type Description } from "../resolver/describe.ts"
import { readContract } from "../rpc/readContract.ts"
import { on, type Reader } from "../rpc/reader.ts"

/**
 * Where a name's resolver delegates live: its resolver, on the chain `reader` reads, and the owner the resolver keeps
 * them under. `description` is the resolver's on ENS's chain; L2 resolvers are PublicResolver forks.
 *
 * @internal
 */
export interface Delegates {
  readonly reader: Reader
  readonly resolver: Address | null
  readonly owner: Address | null
  readonly description: Description | undefined
}

/**
 * The resolver and owner a name's delegates are kept under. In ENS's registries, the name's own resolver and the
 * owner it authorizes. A Basenames or Linea name's are on its L2: its resolver there, and its registry owner, or its
 * NameWrapper holder when wrapped. Other L2 families' resolvers have no delegates: `NameError` (`NameExternal`). The
 * name need not be registered.
 *
 * @internal
 */
export const delegatesOf = Effect.fnUntraced(function*(
  reader: Reader,
  loaded: Loaded
): Effect.fn.Return<Delegates, EnsforgeError.EnsforgeError> {
  const { state, data: { parts } } = loaded
  const location = loaded.kind === "available" ? yield* l2LocationOf(reader, parts) : null
  if (location === null) {
    if (state.resolver === null) return { reader, resolver: null, owner: null, description: undefined }

    const description = yield* describe(reader, state.resolver, parts.node)

    return { reader, resolver: state.resolver, owner: resolverOwner(reader, loaded, description), description }
  }

  const namespaces = reader.ens.deployment.namespaces ?? {}
  const contracts = location.id === "basenames"
    ? namespaces.basenames?.contracts
    : location.id === "linea"
    ? namespaces.linea?.contracts
    : undefined
  if (contracts === undefined) {
    return yield* new NameError.NameError({
      reason: new NameError.NameExternal({
        chainId: location.chainId,
        detail: `ensforge keeps resolver delegates only on Basenames and Linea Names; ${location.id} names have none`
      }),
      ...reader.context
    })
  }

  const l2 = yield* Effect.fromResult(on(reader, location.chainId))
  const nameWrapper = "nameWrapper" in contracts ? contracts.nameWrapper : undefined
  const [resolver, manager] = yield* Effect.all([
    l2ResolverOf(l2, location, parts),
    readContract(l2, {
      address: contracts.registry,
      abi: Abis.v1.ensRegistry,
      functionName: "owner",
      args: [parts.node],
      contractKind: "registry"
    })
  ], { concurrency: "unbounded" })
  // A fork's PublicResolver authorizes the NameWrapper's holder of a wrapped name, as ENS's does.
  const owner = nameWrapper !== undefined && sameAddress(manager, nameWrapper)
    ? yield* readContract(l2, {
      address: nameWrapper,
      abi: Abis.v1.nameWrapper,
      functionName: "ownerOf",
      args: [hexToBigInt(parts.node)],
      contractKind: "wrapper"
    })
    : manager

  return { reader: l2, resolver, owner: nonZero(owner), description: undefined }
})
