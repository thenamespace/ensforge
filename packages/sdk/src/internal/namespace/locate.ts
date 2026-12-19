import * as Abis from "@ensforge/contracts/Abis"
import * as Deployments from "@ensforge/contracts/Deployments"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { type Address, isAddressEqual } from "viem"
import { namehash } from "viem/ens"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Name from "../../Name.ts"
import { nonZero } from "../address.ts"
import type { Parts } from "../name/parts.ts"
import { readContract } from "../rpc/readContract.ts"
import { on, type Reader } from "../rpc/reader.ts"
import type { FoundResolver } from "../rpc/universalResolver.ts"

// The resolution type Namespace's older hybrid resolvers give names in its off-chain database.
const offchainType = BigInt(9999)

/**
 * A Durin name. Durin's Ethereum resolver keys the second-level name (`sub.name.eth` → `name.eth`) to its L2 chain and
 * registry. When the L2 is reachable, the registry must be that name's (`baseNode`), so a stale or wrong entry is not
 * followed; when it is not, Ethereum's answer is trusted.
 */
const locateDurin = Effect.fnUntraced(function*(
  reader: Reader,
  parts: Parts,
  durin: Deployments.DurinDeployment
): Effect.fn.Return<Name.Location | null, EnsforgeError.EnsforgeError> {
  const parent = Arr.join(Str.split(".")(parts.name).slice(-2), ".")
  const node = namehash(parent)
  const [l2ChainId, address] = yield* readContract(reader, {
    address: durin.l1Resolver,
    abi: Abis.durin.interfaces.l1Resolver,
    functionName: "l2Registry",
    args: [node],
    contractKind: "resolver"
  })
  const registry = nonZero(address)
  if (registry === null) return null

  const chainId = Number(l2ChainId)
  const l2 = on(reader, chainId)
  if (Result.isSuccess(l2)) {
    const matches = yield* readContract(l2.success, {
      address: registry,
      abi: Abis.durin.interfaces.l2Registry,
      functionName: "baseNode"
    }).pipe(
      Effect.map((baseNode) => baseNode === node),
      // An L2 that does not answer cannot contradict Ethereum; a contract without `baseNode` does.
      Effect.catch((error) => Effect.succeed(error._tag === "ChainError"))
    )
    if (!matches) return null
  }

  return { kind: "l2", id: "durin", parent, chainId, registry }
})

/**
 * A Namespace name. The older hybrid resolvers keep each parent's resolution type, the L2's chain ID or 9999 for the
 * off-chain database, on the nearest configured ancestor. HybridResolverV2 routes names by route ID, which the
 * deployment maps to chains. On the L2, the nearest ancestor with a registry in the NodeRegistryResolver is the
 * namespace's parent.
 */
const locateNamespace = Effect.fnUntraced(function*(
  reader: Reader,
  parts: Parts,
  served: FoundResolver,
  namespace: Deployments.NamespaceDeployment
): Effect.fn.Return<Name.Location | null, EnsforgeError.EnsforgeError> {
  const labels = Str.split(".")(parts.name)
  // The name's ancestors from its parent up to the second-level name: a TLD is never a namespace's parent.
  const ancestors = Arr.map(labels.slice(1, -1), (_, index) => Arr.join(labels.slice(index + 1), "."))

  let chainId: number | undefined
  let configured: string | undefined
  if (isAddressEqual(served.address, namespace.hybridResolvers.v2)) {
    const route = yield* readContract(reader, {
      address: served.address,
      abi: Abis.namespace.interfaces.hybridResolverV2,
      functionName: "findRoute",
      args: [parts.dns],
      contractKind: "resolver"
    })
    chainId = namespace.routes[Number(route)]
  } else {
    const levels = [parts.name, ...ancestors]
    const configs = yield* Effect.forEach(levels, (level) =>
      readContract(reader, {
        address: served.address,
        abi: Abis.namespace.interfaces.hybridResolver,
        functionName: "configs",
        args: [namehash(level)],
        contractKind: "resolver"
      }), { concurrency: "unbounded" })
    const index = configs.findIndex(([, resolutionType]) => resolutionType !== BigInt(0))
    const resolutionType = configs[index]?.[1] ?? offchainType
    configured = levels[index]
    chainId = resolutionType === offchainType ? undefined : Number(resolutionType)
  }

  if (chainId === undefined) {
    const provider = Deployments.offchainProvider({ chainId: reader.ens.deployment.chainId, resolver: served.address })

    return { kind: "offchain", provider: provider ?? null, parent: configured ?? served.level }
  }

  const located = { kind: "l2", id: "namespace", chainId, parent: configured ?? served.level, registry: null } as const
  const contracts = namespace.chains[chainId]
  const l2 = on(reader, chainId)
  if (contracts === undefined || Result.isFailure(l2)) return located

  const registries = yield* Effect.forEach(ancestors, (ancestor) =>
    readContract(l2.success, {
      address: contracts.nodeRegistryResolver,
      abi: Abis.namespace.interfaces.nodeRegistryResolver,
      functionName: "nodeRegistries",
      args: [namehash(ancestor)]
    }), { concurrency: "unbounded" }).pipe(
      // An L2 that does not answer leaves the registry unknown, not the location.
      Effect.catchTag("ChainError", () => Effect.succeed<ReadonlyArray<Address>>([]))
    )
  const nearest = registries.findIndex((registry) => nonZero(registry) !== null)
  const parent = ancestors[nearest]
  const registry = registries[nearest]

  return parent === undefined || registry === undefined ? located : { ...located, parent, registry }
})

/**
 * Where a name an ancestor's resolver serves lives, from that resolver: an L2 namespace of the client's deployment,
 * an off-chain provider ensforge knows, or `null`. Matching the resolver, not the name, means a parent that changed
 * resolvers is never taken for its old namespace. Loaded lazily: only names served from outside the registries need
 * it.
 *
 * @internal
 */
export const locate = (
  reader: Reader,
  parts: Parts,
  served: FoundResolver
): Effect.Effect<Name.Location | null, EnsforgeError.EnsforgeError> => {
  const deployment = reader.ens.deployment
  const namespaces = deployment.namespaces ?? {}
  const id = Deployments.namespaceOf({ profile: deployment, resolver: served.address })

  switch (id) {
    case "basenames":
    case "linea":
    case "celonames": {
      const namespace = namespaces[id]
      // Only names under the listed parent: the resolver may serve others too.
      if (namespace === undefined || !Str.endsWith(`.${namespace.parent}`)(parts.name)) return Effect.succeed(null)

      return Effect.succeed({
        kind: "l2",
        id,
        parent: namespace.parent,
        chainId: namespace.chainId,
        registry: namespace.contracts.registry
      })
    }
    case "durin":
      return namespaces.durin === undefined ? Effect.succeed(null) : locateDurin(reader, parts, namespaces.durin)
    case "namespace":
      return namespaces.namespace === undefined
        ? Effect.succeed(null)
        : locateNamespace(reader, parts, served, namespaces.namespace)
    case undefined: {
      const provider = Deployments.offchainProvider({ chainId: deployment.chainId, resolver: served.address })

      return Effect.succeed(provider === undefined ? null : { kind: "offchain", provider, parent: served.level })
    }
  }
}
