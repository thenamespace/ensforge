import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import type { Address } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import * as V1Calls from "../name/v1Calls.ts"
import type { Check } from "../permission/evaluate.ts"
import * as Fuses from "../wrapper/fuses.ts"
import type { V1Facts } from "./load.ts"
import { deny, fuseBurned, labelUnknown, type Refusal as RemoveRefusal, type Route } from "./v1Remove.ts"

/**
 * What an ENSv1 subname update changes; whatever is left out keeps its current value. `fuses` come only from an
 * upsert, and only the parent burns them.
 *
 * @internal
 */
export interface Changes {
  readonly owner?: Address | undefined
  readonly resolver?: Address | undefined
  readonly expiry?: bigint | undefined
  readonly fuses?: number | undefined
}

/**
 * The rows of table 1b that update a subname.
 *
 * - `U1`: unwrapped parent, child not held by the NameWrapper: `REG.setSubnodeRecord`.
 * - `U2`: unwrapped parent, wrapped child, no new owner: `REG.setSubnodeRecord` keeping the NameWrapper as owner (H9).
 * - `U3`: unwrapped parent, wrapped child, new owner: the same, stranding the child's token.
 * - `U4`: wrapped parent, wrapped child: `NW.setSubnodeRecord`, or `NW.extendExpiry` for the expiry alone.
 * - `U7`: the wrapped child's holder: `setResolver`, `extendExpiry`, `safeTransferFrom`.
 * - `U8`: the unwrapped child's holder: `REG.setResolver`, then `REG.setOwner` (M14).
 *
 * @internal
 */
export type UpdateRouteId = "U1" | "U2" | "U3" | "U4" | "U7" | "U8"

/**
 * Why an update is refused: also an expired emancipated child (U6), a parent-only change to an unwrapped child of a
 * wrapped parent (U5'), or an expiry for a child that has none or a later one.
 *
 * @internal
 */
export type Refusal = RemoveRefusal | NameError.NameError

/**
 * The first route through which the signer can make every change: a single-call parent route (U1, U2, U4), the
 * holder's route (U7, U8), then the stranding parent route (U3). Otherwise the first unmet requirement.
 *
 * @internal
 */
export const updateRoute = (facts: V1Facts, changes: Changes): Result.Result<Route<UpdateRouteId>, Refusal> => {
  const { held, parentWrapped, current } = facts
  const asParent = facts.parent._tag === "Allowed"
  const reaches = Option.isNone(facts.reach)
  const child = { parentNode: facts.parentNode, label: facts.label ?? "", labelhash: facts.labelhash }
  const nameError = (reason: NameError.Reason) => new NameError.NameError({ reason, ...facts.context })
  const { owner, resolver, expiry, fuses } = changes
  const rewrites = owner !== undefined || resolver !== undefined || fuses !== undefined

  if (parentWrapped && held === "W0") {
    return Result.fail(nameError(
      new NameError.NameExpired({
        expiry: current.expiry,
        detail: "the emancipated subname expired and has no holder; create it again with `Subname.create`"
      })
    ))
  }
  if (expiry !== undefined && held === "U") {
    return Result.fail(nameError(
      new NameError.UnsupportedProtocol({ operation: "expiry", detail: "an unwrapped ENSv1 subname has no expiry" })
    ))
  }

  if (expiry !== undefined && held === "W" && expiry < current.expiry) {
    return Result.fail(
      new InputError.InputError({
        reason: new InputError.InvalidExpiry({
          detail: `the subname expires at ${current.expiry}, and an expiry is never reduced`
        }),
        ...facts.context
      })
    )
  }

  const registryRecord = (newOwner: Address) =>
    V1Calls.registrySetSubnodeRecord(facts.registry, child, {
      owner: newOwner,
      resolver: resolver ?? current.resolver,
      ttl: current.ttl
    })

  if (asParent && !parentWrapped && held !== "W" && fuses === undefined) {
    return Result.succeed({ id: "U1", calls: [registryRecord(owner ?? current.registryOwner)], warnings: [] })
  }
  // H9: the registry owner stays the NameWrapper, so the child stays wrapped and its token valid.
  if (
    asParent && !parentWrapped && held === "W" && owner === undefined && expiry === undefined && fuses === undefined
  ) {
    return Result.succeed({ id: "U2", calls: [registryRecord(current.registryOwner)], warnings: [] })
  }
  // The parent's side always extends its child's expiry; only rewriting it needs the NameWrapper to reach the child.
  if (facts.extendsChildren && held === "W" && !rewrites && expiry !== undefined) {
    return Result.succeed({
      id: "U4",
      calls: [V1Calls.extendExpiry(facts.nameWrapper, child, expiry)],
      warnings: []
    })
  }
  if (asParent && parentWrapped && held === "W" && reaches && facts.label !== undefined) {
    // Emancipating with the child's own expiry could leave it expired, which clears its fuses: the parent's is the
    // longest the NameWrapper allows.
    const kept = Fuses.has(fuses ?? 0, "parentCannotControl") ? facts.parentExpiry : current.expiry

    return Result.succeed({
      id: "U4",
      calls: [
        V1Calls.wrapperSetSubnodeRecord(facts.nameWrapper, child, {
          owner: owner ?? current.wrapperOwner,
          resolver: resolver ?? current.resolver,
          ttl: current.ttl,
          fuses: fuses ?? 0,
          expiry: expiry ?? kept
        })
      ],
      warnings: []
    })
  }

  const holderChecks: ReadonlyArray<Check> = [
    ...(resolver === undefined ? [] : [facts.holder.setResolver]),
    ...(expiry === undefined ? [] : [facts.holder.renew]),
    ...(owner === undefined ? [] : [facts.holder.transfer])
  ]
  const asHolder = fuses === undefined && held !== "W0" && Arr.every(holderChecks, (check) => check._tag === "Allowed")
  if (asHolder && held === "W") {
    return Result.succeed({
      id: "U7",
      calls: [
        ...(resolver === undefined ? [] : [V1Calls.setResolver(facts.nameWrapper, facts.node, resolver)]),
        ...(expiry === undefined ? [] : [V1Calls.extendExpiry(facts.nameWrapper, child, expiry)]),
        ...(owner === undefined
          ? []
          : [V1Calls.safeTransferFrom(facts.nameWrapper, current.wrapperOwner, owner, facts.node)])
      ],
      warnings: []
    })
  }
  // The owner changes last: it gives up the signer's authority.
  if (asHolder && held === "U") {
    return Result.succeed({
      id: "U8",
      calls: [
        ...(resolver === undefined ? [] : [V1Calls.setResolver(facts.registry, facts.node, resolver)]),
        ...(owner === undefined ? [] : [V1Calls.setOwner(facts.registry, facts.node, owner)])
      ],
      warnings: []
    })
  }
  if (asParent && !parentWrapped && held === "W" && expiry === undefined && fuses === undefined) {
    return Result.succeed({
      id: "U3",
      calls: [registryRecord(owner ?? current.registryOwner)],
      warnings: [{
        code: "WRAPPER_TOKEN_STRANDED",
        message:
          "The parent rewrites the wrapped subname in the registry: its NameWrapper token stays with its holder and controls nothing."
      }]
    })
  }

  if (asParent && parentWrapped && held === "U") {
    return Result.fail(nameError(
      new NameError.NameNotWrapped({
        detail:
          "the NameWrapper holds the parent but not the subname, so only the subname's holder changes it; or remove it and create it again"
      })
    ))
  }
  if (asParent && parentWrapped && Option.isSome(facts.reach)) return Result.fail(fuseBurned(facts, facts.reach.value))
  if (asParent && parentWrapped && facts.label === undefined) return Result.fail(labelUnknown(facts))

  const holderDenied = Arr.findFirst(
    holderChecks,
    (check) => check._tag === "Denied" && check.reason._tag !== "NotOwner"
  )
  const parentDenied = asParent ? Option.none() : deny(facts, facts.parent)

  return Result.fail(Option.getOrElse(
    Option.orElse(Option.flatMap(holderDenied, (check) => deny(facts, check)), () => parentDenied),
    () =>
      new AuthorizationError.AuthorizationError({
        reason: new AuthorizationError.NotOwner({
          detail: asParent
            ? "the parent cannot make this change from its side; the subname's holder can"
            : "neither the parent's nor the subname's holder"
        }),
        ...facts.context,
        contract: parentWrapped || held === "W" ? facts.nameWrapper : facts.registry
      })
  ))
}
