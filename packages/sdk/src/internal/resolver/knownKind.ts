import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import type { Address } from "viem"

import type * as Resolver from "../../Resolver.ts"
import { isOneOf } from "../address.ts"
import type { Reader } from "../rpc/reader.ts"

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
