import * as Effect from "effect/Effect"
import { type Address, maxUint256 } from "viem"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as InputError from "../InputError.ts"
import * as Role from "../Role.ts"
import { requireAddress } from "./address.ts"

/**
 * An account and the roles it gets on a new registry or resolver.
 *
 * @internal
 */
export interface Grant {
  readonly account: Address
  readonly roleBitmap: bigint
}

/**
 * The grants a deploy option lists, with each account checked and its roles given as names of `target`'s table or a
 * `uint256` bitmap.
 *
 * @internal
 */
export const grantsOf = <const T extends Role.Target>(
  grants: ReadonlyArray<{ readonly account: string; readonly roles: ReadonlyArray<Role.NameOf<T>> | bigint }>,
  target: T,
  context: EnsforgeError.Context
): Effect.Effect<Array<Grant>, InputError.InputError> =>
  Effect.forEach(grants, (grant) =>
    Effect.gen(function*(): Effect.fn.Return<Grant, InputError.InputError> {
      const account = yield* Effect.fromResult(requireAddress(grant.account, "grants.account", context))
      if (typeof grant.roles !== "bigint") {
        return { account, roleBitmap: yield* Effect.fromResult(Role.from(grant.roles, target)) }
      }
      if (grant.roles < BigInt(0) || grant.roles > maxUint256) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidRoles({ input: grant.roles, detail: "a role bitmap is a uint256" }),
          ...context
        })
      }

      return { account, roleBitmap: grant.roles }
    }))
