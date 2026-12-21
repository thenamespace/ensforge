import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, hexToBigInt } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { isOneOf, nonZero } from "../address.ts"
import { blockTimestamp, readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import type { Parts } from "./parts.ts"

/**
 * ENSv2's `IPermissionedRegistry.Status`.
 *
 * @internal
 */
export const RegistryStatus = { available: 0, reserved: 1, registered: 2 } as const

/**
 * A name's ENSv1 records.
 *
 * @internal
 */
export interface V1Data {
  readonly registry: Address
  readonly registryOwner: Address
  readonly resolver: Address
  readonly ttl: bigint
  /** NameWrapper data; zeros when the name is not wrapped. */
  readonly wrapper: { readonly owner: Address; readonly fuses: number; readonly expiry: bigint }
  /** For `.eth` second-level names only. */
  readonly registrar:
    | {
      /** The token holder; `undefined` once expired, when the registrar reverts. */
      readonly registrant: Address | undefined
      readonly expiry: bigint
      readonly gracePeriod: bigint
    }
    | undefined
}

/**
 * A name's ENSv2 entry in its parent registry.
 *
 * @internal
 */
export interface V2Data {
  readonly registry: Address
  readonly state: {
    readonly status: number
    readonly expiry: bigint
    readonly latestOwner: Address
    readonly tokenId: bigint
    readonly resource: bigint
  }
  /** `undefined` when the label is known only by its hash: ENSv2 looks labels up by text. */
  readonly resolver: Address | undefined
  readonly subregistry: Address | undefined
  /** The `.eth` registrar's grace period, for `.eth` second-level names. */
  readonly gracePeriod: bigint | undefined
}

/**
 * What ENS's registries hold about a name, read in two batched rounds.
 *
 * @internal
 */
export interface NameData {
  readonly parts: Parts
  /** The timestamp of the block the data was read at. */
  readonly now: bigint
  readonly v1: V1Data | undefined
  /** `undefined` without ENSv2, or when the name has no ENSv2 parent registry. */
  readonly v2: V2Data | undefined
  /**
   * Whether ENSv2 resolution of the name ends at a resolver that reads ENSv1: the ENSv1 bridge or a DNS TLD
   * resolver. `undefined` without ENSv2 at the read block.
   */
  readonly reachesV1: boolean | undefined
}

// A block before ENSv2 was deployed has no code at its addresses: the name has no ENSv2 data there.
const beforeDeployment = (error: EnsforgeError.EnsforgeError) =>
  error._tag === "ConfigError" && error.reason._tag === "ContractNotDeployed"

const readV1 = (reader: Reader, parts: Parts) => {
  const contracts = reader.ens.deployment.v1?.contracts
  if (contracts === undefined) return Effect.undefined

  const tokenId = hexToBigInt(parts.labelhash)
  const registry = { address: contracts.registry, abi: Abis.v1.ensRegistry, contractKind: "registry" } as const
  const registrar = { address: contracts.baseRegistrar, abi: Abis.v1.baseRegistrar, contractKind: "registrar" } as const

  return Effect.all({
    registryOwner: readContract(reader, { ...registry, functionName: "owner", args: [parts.node] }),
    resolver: readContract(reader, { ...registry, functionName: "resolver", args: [parts.node] }),
    ttl: readContract(reader, { ...registry, functionName: "ttl", args: [parts.node] }),
    wrapper: readContract(reader, {
      address: contracts.nameWrapper,
      abi: Abis.v1.nameWrapper,
      functionName: "getData",
      args: [hexToBigInt(parts.node)],
      contractKind: "wrapper"
    }),
    registrar: parts.isEth2ld
      ? Effect.all({
        registrant: readContractOrUndefined(reader, { ...registrar, functionName: "ownerOf", args: [tokenId] }),
        expiry: readContract(reader, { ...registrar, functionName: "nameExpires", args: [tokenId] }),
        gracePeriod: readContract(reader, { ...registrar, functionName: "GRACE_PERIOD" })
      }, { concurrency: "unbounded" })
      : Effect.undefined
  }, { concurrency: "unbounded" }).pipe(
    Effect.map(({ wrapper: [owner, fuses, expiry], ...rest }): V1Data => ({
      registry: contracts.registry,
      ...rest,
      wrapper: { owner, fuses, expiry }
    }))
  )
}

const readV2 = Effect.fnUntraced(function*(reader: Reader, parts: Parts) {
  const contracts = reader.ens.deployment.v2?.contracts
  if (contracts === undefined) return undefined

  const found = yield* Effect.all({
    registry: readContract(reader, {
      address: contracts.universalHelper,
      abi: Abis.v2.universalHelper,
      functionName: "findParentRegistry",
      args: [parts.dns]
    }),
    gracePeriod: parts.isEth2ld
      ? readContract(reader, {
        address: contracts.ethRegistrar,
        abi: Abis.v2.ethRegistrar,
        functionName: "GRACE_PERIOD"
      })
      : Effect.undefined
  }, { concurrency: "unbounded" }).pipe(Effect.catchIf(beforeDeployment, () => Effect.undefined))
  const registry = nonZero(found?.registry)
  if (found === undefined || registry === null) return undefined

  const parent = { address: registry, abi: Abis.v2.permissionedRegistry, contractKind: "registry" } as const
  const reads = yield* Effect.all({
    state: readContract(reader, { ...parent, functionName: "getState", args: [hexToBigInt(parts.labelhash)] }),
    resolver: parts.encodedLabel
      ? Effect.undefined
      : readContract(reader, { ...parent, functionName: "getResolver", args: [parts.label] }),
    subregistry: parts.encodedLabel
      ? Effect.undefined
      : readContract(reader, { ...parent, functionName: "getSubregistry", args: [parts.label] })
  }, { concurrency: "unbounded" })

  return { registry, gracePeriod: found.gracePeriod, ...reads } satisfies V2Data
})

// `findResolver` on ENSv2's Universal Resolver implementation, not the public proxy: before the launch the proxy may
// still forward to ENSv1's. A revert, a name ENSv2 cannot walk, reaches nothing.
const readReachesV1 = (
  reader: Reader,
  parts: Parts
): Effect.Effect<boolean | undefined, EnsforgeError.EnsforgeError> => {
  const v2 = reader.ens.deployment.v2
  if (v2 === undefined) return Effect.undefined

  return readContractOrUndefined(reader, {
    address: v2.implementations.universalResolver,
    abi: Abis.v2.universalResolver,
    functionName: "findResolver",
    args: [parts.dns]
  }).pipe(
    Effect.map((found) => {
      const resolver = nonZero(found?.[0])

      return resolver !== null
        && isOneOf(resolver, [v2.migration.ensV1Resolver, v2.dns?.tldResolver, v2.dns?.legacyTldResolver])
    }),
    Effect.catchIf(beforeDeployment, () => Effect.undefined)
  )
}

/**
 * Reads a name's ENSv1 and ENSv2 records. The reads of each round run concurrently, so each round is one multicall.
 *
 * @internal
 */
export const readName = (reader: Reader, parts: Parts): Effect.Effect<NameData, EnsforgeError.EnsforgeError> =>
  Effect.all({
    now: blockTimestamp(reader),
    v1: readV1(reader, parts),
    v2: readV2(reader, parts),
    reachesV1: readReachesV1(reader, parts)
  }, { concurrency: "unbounded" }).pipe(Effect.map((data) => ({ parts, ...data })))
