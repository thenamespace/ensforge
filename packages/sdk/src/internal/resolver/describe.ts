import * as Abis from "@ensforge/contracts/Abis"
import * as InterfaceIds from "@ensforge/contracts/InterfaceIds"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { type Address, type Hex, isAddressEqual } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Resolver from "../../Resolver.ts"
import { isOneOf } from "../address.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

const profileIds = {
  addr: InterfaceIds.resolverProfiles.addr,
  addresses: InterfaceIds.resolverProfiles.address,
  text: InterfaceIds.resolverProfiles.text,
  contentHash: InterfaceIds.resolverProfiles.contenthash,
  abi: InterfaceIds.resolverProfiles.abi,
  pubkey: InterfaceIds.resolverProfiles.pubkey,
  name: InterfaceIds.resolverProfiles.name,
  interfaces: InterfaceIds.resolverProfiles.interface,
  data: InterfaceIds.resolverProfiles.data,
  extended: InterfaceIds.resolverProfiles.extended
} as const satisfies Record<keyof Resolver.Profiles, Hex>

// PermissionedResolvers declare only their setters through ERC-165 and answer every read through `resolve()`; the
// contract fixes their profiles.
const permissionedProfiles: Resolver.Profiles = {
  addr: true,
  addresses: true,
  text: true,
  contentHash: true,
  abi: true,
  pubkey: false,
  name: true,
  interfaces: true,
  data: true,
  extended: true
}

const authorizationOf: Record<Resolver.Kind, Resolver.Authorization> = {
  "public-resolver": "owner",
  "public-resolver-v2": "owner",
  "permissioned-resolver": "roles",
  // Bridges and DNS resolvers derive records from elsewhere: nothing can be written to them.
  "ens-v1-resolver": "none",
  "ens-v2-resolver": "none",
  dns: "none",
  extended: "unknown",
  custom: "unknown"
}

/**
 * The kind of a resolver the client's deployment names, by its address alone.
 *
 * @internal
 */
export const knownKind = (reader: Reader, resolver: Address): Resolver.Kind | undefined => {
  const { v1, v2 } = reader.ens.deployment
  const known: ReadonlyArray<readonly [ReadonlyArray<Address | undefined>, Resolver.Kind]> = [
    [[v2?.migration.ensV1Resolver], "ens-v1-resolver"],
    [[v2?.contracts.ensV2Resolver], "ens-v2-resolver"],
    [[v2?.contracts.publicResolver], "public-resolver-v2"],
    [
      [v1?.contracts.publicResolver, ...v1?.legacyPublicResolvers ?? [], ...v1?.frozenPublicResolvers ?? []],
      "public-resolver"
    ],
    [[
      v1?.contracts.offchainDnsResolver,
      v2?.dns?.tldResolver,
      v2?.dns?.legacyTldResolver,
      v2?.dns?.aliasResolver,
      v2?.dns?.txtResolver
    ], "dns"]
  ]

  return Option.getOrUndefined(Arr.findFirst(known, ([addresses]) => isOneOf(resolver, addresses)))?.[1]
}

/**
 * What a resolver is: its kind, who may write to it, the profiles it supports and its record version.
 *
 * @internal
 */
export interface Description {
  readonly kind: Resolver.Kind
  readonly authorization: Resolver.Authorization
  readonly profiles: Resolver.Profiles
  readonly version: bigint | null
}

// A resolver that is not a contract, such as an account, or not ERC-165, answers nothing. `gas` bounds each read of
// it; a bounded read that fails is no answer.
const fromResolver = <A>(
  read: (gas: bigint | undefined) => Effect.Effect<A | undefined, EnsforgeError.EnsforgeError>,
  gas: bigint | undefined
) =>
  read(gas).pipe(
    Effect.catchIf(
      (error) => gas !== undefined || (error._tag === "ConfigError" && error.reason._tag === "ContractNotDeployed"),
      () => Effect.undefined
    )
  )

/**
 * Describes the resolver at `resolver` for `node` in one batched round: ERC-165 profile checks, the record version,
 * and whether ENSv2's public resolver set lists it (the set lists ENSv1's older public resolvers too).
 *
 * @internal
 */
export const describe = Effect.fnUntraced(function*(
  reader: Reader,
  resolver: Address,
  node: Hex
): Effect.fn.Return<Description, EnsforgeError.EnsforgeError> {
  const deployment = reader.ens.deployment
  // The deployment's resolvers live on its own chain; on another, such as an L2, only ERC-165 tells.
  const onEnsChain = reader.chainId === deployment.chainId
  const publicResolverSet = onEnsChain ? deployment.v2?.migration.publicResolverSet : undefined
  const known = onEnsChain ? knownKind(reader, resolver) : undefined
  // PublicResolverV2 authorizes writes through the NameWrapper's owner of the name, so it takes none for a name the
  // NameWrapper never saw.
  const nameWrapper = known === "public-resolver-v2" ? deployment.v1?.contracts.nameWrapper : undefined

  const supports = (interfaceId: Hex, gas: bigint | undefined) =>
    fromResolver((bound) =>
      readContractOrUndefined(reader, {
        address: resolver,
        abi: Abis.shared.erc165,
        functionName: "supportsInterface",
        args: [interfaceId],
        gas: bound
      }), gas).pipe(Effect.map((supported) => supported === true))

  const round = (gas: bigint | undefined) =>
    Effect.all({
      profiles: Effect.all({
        addr: supports(profileIds.addr, gas),
        addresses: supports(profileIds.addresses, gas),
        text: supports(profileIds.text, gas),
        contentHash: supports(profileIds.contentHash, gas),
        abi: supports(profileIds.abi, gas),
        pubkey: supports(profileIds.pubkey, gas),
        name: supports(profileIds.name, gas),
        interfaces: supports(profileIds.interfaces, gas),
        data: supports(profileIds.data, gas),
        extended: supports(profileIds.extended, gas)
      }, { concurrency: "unbounded" }),
      permissioned: supports(InterfaceIds.resolver.permissionedResolver, gas),
      unknownToWrapper: nameWrapper === undefined
        ? Effect.succeed(false)
        : readContractOrUndefined(reader, {
          address: nameWrapper,
          abi: Abis.v1.nameWrapper,
          functionName: "names",
          args: [node]
        }).pipe(Effect.map((name) => name === undefined || name === "0x")),
      listed: publicResolverSet === undefined
        ? Effect.succeed(false)
        : readContractOrUndefined(reader, {
          address: publicResolverSet,
          abi: Abis.v2.permissionedAddressSet,
          functionName: "includes",
          args: [resolver]
        }).pipe(Effect.map((included) => included === true)),
      version: fromResolver((bound) =>
        readContractOrUndefined(reader, {
          address: resolver,
          abi: Abis.shared.versionableResolver,
          functionName: "recordVersions",
          args: [node],
          gas: bound
        }), gas)
    }, { concurrency: "unbounded" })

  // One batched round has no per-call gas bound, so a resolver that burns gas or returns huge data fails it at the
  // RPC. Read one by one within the 30,000 gas EIP-165 allows `supportsInterface`: such a resolver just does not
  // answer.
  const { profiles, permissioned, unknownToWrapper, listed, version } = yield* round(undefined).pipe(
    Effect.catchTag("ChainError", () => round(BigInt(30_000)))
  )
  const kind: Resolver.Kind = known
    ?? (permissioned ? "permissioned-resolver" : listed ? "public-resolver" : profiles.extended ? "extended" : "custom")
  // Resolvers bound to the registry ENS replaced in 2020 can no longer be written.
  const frozen = onEnsChain
    && (deployment.v1?.frozenPublicResolvers ?? []).some((address) => isAddressEqual(address, resolver))

  return {
    kind,
    authorization: frozen || unknownToWrapper ? "none" : authorizationOf[kind],
    profiles: kind === "permissioned-resolver" ? permissionedProfiles : profiles,
    version: version ?? null
  }
})
