import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"

import type * as AuthorizationError from "../../AuthorizationError.ts"
import type * as NameError from "../../NameError.ts"
import { parts as toParts } from "../name/parts.ts"
import type { Explainer } from "../write/explain.ts"
import { explainFor } from "./check.ts"
import type { Operation } from "./evaluate.ts"
import type { ResolverTarget } from "./facts.ts"

/**
 * A write's explainer for reverts the contract gave no reason for: the permission engine's answer for `operations` on
 * `name`, for the account the plan's calls ran as: the route's when a route sent it, as the pre-sign checks used,
 * else the signer's. A name that does not parse, or a read that fails, explains nothing.
 *
 * @internal
 */
export const permissionExplainer = (
  name: string,
  operations: ReadonlyArray<Operation>,
  resolver?: ResolverTarget | undefined
): Explainer<AuthorizationError.AuthorizationError | NameError.NameError> =>
({ reader, plan, sender, context }) => {
  const account = sender ?? context.account ?? plan.account
  const parts = toParts(name, context)
  if (account === undefined || Result.isFailure(parts)) return Effect.succeedNone

  return explainFor(reader, parts.success, account, operations, resolver).pipe(
    Effect.orElseSucceed(() => Option.none())
  )
}
