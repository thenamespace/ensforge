import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import { namesOf } from "../role/table.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * Fails with `MissingRoles` before signing unless `account` holds `roles` on an ENSv2 registry: on a name's token
 * (which also counts the registry's root roles), or at the root alone when `tokenId` is `null`.
 *
 * @internal
 */
export const requireRegistryRoles = Effect.fnUntraced(function*(reader: Reader, options: {
  readonly registry: Address
  readonly tokenId: bigint | null
  readonly roles: bigint
  readonly account: Address
}): Effect.fn.Return<void, EnsforgeError.EnsforgeError> {
  const registry = { address: options.registry, abi: Abis.v2.permissionedRegistry, contractKind: "registry" } as const
  const held = options.tokenId === null
    ? yield* readContract(reader, { ...registry, functionName: "hasRootRoles", args: [options.roles, options.account] })
    : yield* readContract(reader, {
      ...registry,
      functionName: "hasRoles",
      args: [options.tokenId, options.roles, options.account]
    })
  if (held) return

  return yield* new AuthorizationError.AuthorizationError({
    reason: new AuthorizationError.MissingRoles({
      roles: options.roles,
      roleNames: namesOf(options.roles, "registry"),
      ...(options.tokenId === null ? { detail: "at the registry's root" } : {})
    }),
    ...reader.context,
    account: options.account,
    contract: options.registry
  })
})
