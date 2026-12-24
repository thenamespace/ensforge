import * as Abis from "@ensforge/contracts/Abis"
import * as InterfaceIds from "@ensforge/contracts/InterfaceIds"
import * as Effect from "effect/Effect"
import { isAddressEqual, isHex } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Resolver from "../../Resolver.ts"
import * as ResolverError from "../../ResolverError.ts"
import { load } from "../name/load.ts"
import { l2LocationOf, l2Reader } from "../name/location.ts"
import { parts as toParts } from "../name/parts.ts"
import { l2ResolverOf } from "../namespace/l2Resolver.ts"
import { readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { findResolver, resolve as resolveThroughUniversalResolver } from "../rpc/universalResolver.ts"
import { describe } from "./describe.ts"
import { readsEnsV1, servingResolver } from "./serving.ts"

const resolverNotFound = (strict: boolean | undefined, reader: Reader.Reader, ensName: string) =>
  strict === true
    ? Effect.fail(
      new ResolverError.ResolverError({ reason: new ResolverError.ResolverNotFound({ ensName }), ...reader.context })
    )
    : Effect.succeed(null)

/** @internal */
export const get = Effect.fn("Resolver.get")(function*(
  ens: Ensforge.Ensforge,
  options: Resolver.get.Parameters
): Effect.fn.Return<Resolver.Info | null, EnsforgeError.EnsforgeError> {
  const context = { operation: "Resolver.get", ensName: options.name }
  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))

  // Both share the first batched round: the registry knows the name's own resolver, the Universal Resolver which one
  // serves it when it has none.
  const { loaded, found } = yield* Effect.all({ loaded: load(reader, parts), found: findResolver(reader, parts) }, {
    concurrency: "unbounded"
  })
  const own = loaded.state.resolver
  const served = own === null ? yield* servingResolver(reader, parts.name, found) : null

  // A name a parent's resolver serves may live on an L2: describe its resolver there. Every L2 namespace's resolver
  // lets the name's owner write its records.
  if (own === null && served?.inherited === true && reader.blockNumber === undefined) {
    const location = yield* l2LocationOf(reader, parts)
    const l2 = location === null ? null : yield* Effect.fromResult(l2Reader(reader, location, options.strict === true))
    if (location !== null && l2 !== null) {
      const resolver = yield* l2ResolverOf(l2, location, parts)
      if (resolver === null) return yield* resolverNotFound(options.strict, reader, parts.name)

      const description = yield* describe(l2, resolver, parts.node)

      return {
        address: resolver,
        chainId: l2.chainId,
        inherited: false,
        serving: true,
        ...description,
        authorization: "owner"
      }
    }
  }

  const address = own ?? served?.address
  if (address === undefined) return yield* resolverNotFound(options.strict, reader, parts.name)

  const description = yield* describe(reader, address, parts.node)
  // A parent's resolver serves the name only as an ENSIP-10 extended resolver.
  if (own === null && served?.inherited === true && !description.profiles.extended) {
    return yield* resolverNotFound(options.strict, reader, parts.name)
  }

  // ENSv2 sends premigrated ENSv1 names to the ENSv1 bridge, and DNS names to a DNS TLD resolver: both read the
  // ENSv1 resolver described here.
  const serving = own === null || (found !== null && (readsEnsV1(reader, found.address)
    || isAddressEqual(found.address, own)))

  return { address, chainId: reader.chainId, inherited: own === null, serving, ...description }
})

/** @internal */
export const getLink = Effect.fn("Resolver.getLink")(function*(
  ens: Ensforge.Ensforge,
  options: Resolver.getLink.Parameters
): Effect.fn.Return<Resolver.Link | null, EnsforgeError.EnsforgeError> {
  const context = { operation: "Resolver.getLink", ensName: options.name }
  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const strict = options.strict === true

  const { state } = yield* load(reader, parts)
  const resolver = state.resolver
  if (resolver === null) return yield* resolverNotFound(strict, reader, parts.name)

  const permissioned = yield* readContractOrUndefined(reader, {
    address: resolver,
    abi: Abis.shared.erc165,
    functionName: "supportsInterface",
    args: [InterfaceIds.resolver.permissionedResolver]
  }).pipe(
    // An account set as the resolver supports nothing.
    Effect.catchIf(
      (error) => error._tag === "ConfigError" && error.reason._tag === "ContractNotDeployed",
      () => Effect.undefined
    )
  )
  if (permissioned !== true) {
    if (!strict) return null

    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverProfileUnsupported({ detail: "only PermissionedResolvers link records" }),
      ...reader.context,
      contract: resolver
    })
  }

  const recordId = yield* readContract(reader, {
    address: resolver,
    abi: Abis.v2.permissionedResolver,
    functionName: "getRecordId",
    args: [parts.node],
    contractKind: "resolver"
  })
  // Record ID 0: the name has never had records on this resolver.
  if (recordId !== BigInt(0)) return { resolver, recordId }
  if (!strict) return null

  return yield* new ResolverError.ResolverError({
    reason: new ResolverError.RecordNotFound({ record: "record set" }),
    ...reader.context,
    contract: resolver
  })
})

/** @internal */
export const resolve = Effect.fn("Resolver.resolve")(function*(
  ens: Ensforge.Ensforge,
  options: Resolver.resolve.Parameters
): Effect.fn.Return<Resolver.resolve.Result, EnsforgeError.EnsforgeError> {
  const context = { operation: "Resolver.resolve", ensName: options.name }
  // A resolver call is a 4-byte selector at least.
  if (!isHex(options.data) || options.data.length < 10) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidArgument({
        argument: "data",
        input: options.data,
        detail: "resolver calldata starts with a 4-byte selector"
      }),
      ...context
    })
  }

  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))

  return yield* resolveThroughUniversalResolver(reader, parts, options.data)
})
