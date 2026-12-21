import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { zeroAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import type * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import { invalidName } from "../name/normalize.ts"
import * as V1Calls from "../name/v1Calls.ts"
import type { Check } from "../permission/evaluate.ts"
import type { V1Facts } from "./load.ts"

/**
 * The calls one row of the ENSv1 route table sends, in one step (`research/fixes-1.2/subnames-v1.md` §1).
 *
 * @internal
 */
export interface Route<Id extends string> {
  readonly id: Id
  readonly calls: ReadonlyArray<Plan.Call>
  readonly warnings: ReadonlyArray<Plan.Warning>
}

/**
 * The rows of table 1a that remove a subname.
 *
 * - `R1`: unwrapped parent, child not held by the NameWrapper: `REG.setSubnodeRecord(…, 0, 0, 0)`.
 * - `R3`: unwrapped parent, wrapped child: the same, stranding the child's token.
 * - `R4`: wrapped parent, wrapped child: `NW.setSubnodeRecord(…, 0, …)`.
 * - `R5`: wrapped parent, child the NameWrapper does not hold: wrap it to the signer, then delete it.
 * - `R6`, `R7`: the child's holder clears it in the registry or the NameWrapper.
 *
 * @internal
 */
export type RemoveRouteId = "R1" | "R3" | "R4" | "R5" | "R6" | "R7"

/**
 * Why a route is refused: an authorization the signer lacks, or a label the NameWrapper needs in text.
 *
 * @internal
 */
export type Refusal = AuthorizationError.AuthorizationError | InputError.InputError

/** @internal */
export const deny = (facts: V1Facts, check: Check): Option.Option<AuthorizationError.AuthorizationError> =>
  check._tag === "Denied"
    ? Option.some(
      new AuthorizationError.AuthorizationError({ reason: check.reason, ...facts.context, contract: check.contract })
    )
    : Option.none()

/** @internal */
export const fuseBurned = (
  facts: V1Facts,
  reason: AuthorizationError.FuseBurned
): AuthorizationError.AuthorizationError =>
  new AuthorizationError.AuthorizationError({ reason, ...facts.context, contract: facts.nameWrapper })

/** @internal */
export const labelUnknown = (facts: V1Facts): InputError.InputError =>
  invalidName(facts.context.ensName ?? facts.labelhash, {
    detail: "the NameWrapper needs the subname's label, which is known only by its hash; pass the name with its label"
  }, facts.context)

/**
 * The first route through which the signer can remove an ENSv1 subname, in the order of 057 decisions 4 and 5: a
 * single-call parent route that strands nothing, the holder's route, wrap-then-delete, the stranding parent route.
 * Otherwise the refusal of the route the signer has authority on, else the parent's `NotOwner` (R8 included: only the
 * parent removes an expired emancipated child).
 *
 * @internal
 */
export const removeRoute = (facts: V1Facts): Result.Result<Route<RemoveRouteId>, Refusal> => {
  const { held, parentWrapped, signer } = facts
  const asParent = facts.parent._tag === "Allowed"
  const asHolder = facts.holder.clearRecord._tag === "Allowed"
  const reaches = Option.isNone(facts.reach)
  const child = { parentNode: facts.parentNode, label: facts.label ?? "", labelhash: facts.labelhash }
  const zero = { owner: zeroAddress, resolver: zeroAddress, ttl: BigInt(0) }
  const wrapperZero = { ...zero, fuses: 0, expiry: BigInt(0) }

  if (asParent && !parentWrapped && held !== "W") {
    return Result.succeed({
      id: "R1",
      calls: [V1Calls.registrySetSubnodeRecord(facts.registry, child, zero)],
      warnings: []
    })
  }
  if (asParent && parentWrapped && held === "W" && reaches && facts.label !== undefined) {
    return Result.succeed({
      id: "R4",
      calls: [V1Calls.wrapperSetSubnodeRecord(facts.nameWrapper, child, wrapperZero)],
      warnings: []
    })
  }
  if (asHolder && held !== "W0") {
    return Result.succeed(
      held === "U"
        ? { id: "R6", calls: [V1Calls.clearRecord(facts.registry, facts.node)], warnings: [] }
        : { id: "R7", calls: [V1Calls.clearRecord(facts.nameWrapper, facts.node)], warnings: [] }
    )
  }
  // The NameWrapper cannot give a child it does not hold to the zero address (`_mint` reverts), so it wraps it to the
  // signer first. Both calls go in one step: the child must never be left wrapped to the signer alone.
  if (asParent && parentWrapped && reaches && facts.label !== undefined) {
    return Result.succeed({
      id: "R5",
      calls: [
        V1Calls.wrapperSetSubnodeOwner(facts.nameWrapper, child, { owner: signer, fuses: 0, expiry: BigInt(0) }),
        V1Calls.wrapperSetSubnodeRecord(facts.nameWrapper, child, wrapperZero)
      ],
      warnings: []
    })
  }
  if (asParent && !parentWrapped) {
    return Result.succeed({
      id: "R3",
      calls: [V1Calls.registrySetSubnodeRecord(facts.registry, child, zero)],
      warnings: [{
        code: "WRAPPER_TOKEN_STRANDED",
        message:
          "The parent removes the wrapped subname in the registry: its NameWrapper token stays with its holder and controls nothing."
      }]
    })
  }

  if (asParent && Option.isSome(facts.reach)) return Result.fail(fuseBurned(facts, facts.reach.value))
  if (asParent) return Result.fail(labelUnknown(facts))

  const holderFuse = facts.holder.clearRecord._tag === "Denied" && facts.holder.clearRecord.reason._tag === "FuseBurned"
    ? deny(facts, facts.holder.clearRecord)
    : Option.none()

  return Result.fail(Option.getOrElse(
    Option.orElse(holderFuse, () => deny(facts, facts.parent)),
    () =>
      new AuthorizationError.AuthorizationError({
        reason: new AuthorizationError.NotOwner({}),
        ...facts.context,
        contract: parentWrapped ? facts.nameWrapper : facts.registry
      })
  ))
}
