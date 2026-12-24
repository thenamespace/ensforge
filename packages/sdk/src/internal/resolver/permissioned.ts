import * as Abis from "@ensforge/contracts/Abis"
import * as InterfaceIds from "@ensforge/contracts/InterfaceIds"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as ResolverError from "../../ResolverError.ts"
import type { Loaded } from "../name/load.ts"
import { requireLanded } from "../plan/earlier.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * The name's own resolver, which must be an ENSv2 PermissionedResolver: `ResolverNotFound` without one,
 * `ResolverProfileUnsupported` for another kind. `feature` names what needs it, for the error.
 *
 * @internal
 */
export const requirePermissionedResolver = Effect.fnUntraced(function*(
  reader: Reader,
  { state }: Loaded,
  feature: string
): Effect.fn.Return<Address, EnsforgeError.EnsforgeError> {
  const resolver = state.resolver
  if (resolver === null) {
    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverNotFound({ ensName: reader.context.ensName }),
      ...reader.context
    })
  }

  yield* requireLanded(reader, resolver)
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
  if (permissioned === true) return resolver

  return yield* new ResolverError.ResolverError({
    reason: new ResolverError.ResolverProfileUnsupported({ detail: `only PermissionedResolvers support ${feature}` }),
    ...reader.context,
    contract: resolver
  })
})
