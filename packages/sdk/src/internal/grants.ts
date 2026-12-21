import * as Effect from "effect/Effect"
import type { Address } from "viem"

import type * as EnsforgeError from "../EnsforgeError.ts"
import type * as InputError from "../InputError.ts"
import type * as Role from "../Role.ts"
import { requireAddress } from "./address.ts"
import { roleBitmapOf } from "./role/bitmap.ts"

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
      const roleBitmap = yield* Effect.fromResult(roleBitmapOf(grant.roles, target, context))

      return { account, roleBitmap }
    }))
