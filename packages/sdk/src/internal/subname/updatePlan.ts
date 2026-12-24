import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { type Address, isAddressEqual, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Subname from "../../Subname.ts"
import type * as Write from "../../Write.ts"
import { nonZero, requireAddress } from "../address.ts"
import type { Loaded } from "../name/load.ts"
import { requireSameOwner } from "../name/planned.ts"
import { requestedResolver, requireRegistered, setResolverCall } from "../name/write.ts"
import { authorize } from "../permission/check.ts"
import type { Operation } from "../permission/evaluate.ts"
import { make as makePlan } from "../plan/plan.ts"
import type { Reader } from "../rpc/reader.ts"
import { requireExpiry } from "../wrapper/expiry.ts"
import type { Explainer } from "../write/explain.ts"
import { make as makeWrite } from "../write/write.ts"
import { load, senderOf, subnameReader, v1Facts } from "./load.ts"
import { type Changes, updateRoute, type UpdateRouteId } from "./v1Update.ts"
import * as V2Calls from "./v2Calls.ts"

const operation = "Subname.update"

/**
 * The checked changes of an update; `resolver` is the zero address when it is removed.
 *
 * @internal
 */
export const readChanges = Effect.fnUntraced(function*(
  reader: Reader,
  child: Loaded,
  options: Pick<Subname.update.Options, "owner" | "resolver" | "expiry">
): Effect.fn.Return<Changes, EnsforgeError.EnsforgeError> {
  const owner = options.owner === undefined
    ? undefined
    : yield* Effect.fromResult(requireAddress(options.owner, "owner", reader.context))
  if (owner !== undefined && isAddressEqual(owner, zeroAddress)) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidAddress({
        input: owner,
        detail: "remove the subname with `Subname.remove` instead"
      }),
      ...reader.context
    })
  }
  const resolver = options.resolver === undefined
    ? undefined
    : options.resolver === null
    ? zeroAddress
    : yield* requestedResolver(reader, child, options.resolver)

  if (options.expiry !== undefined) yield* Effect.fromResult(requireExpiry(options.expiry, reader.context))

  return { owner, resolver, expiry: options.expiry }
})

/**
 * The checks and calls of an ENSv2 subname's update: `setResolver` on its token, `renew` with the root role (D9.6).
 * Its owner changes only through `Name.transfer` (KL-24), and a child that never expires cannot get an expiry
 * (KL-25).
 *
 * @internal
 */
export const v2Update = Effect.fnUntraced(function*(
  reader: Reader,
  child: Loaded,
  signer: Address,
  changes: Changes
): Effect.fn.Return<ReadonlyArray<Plan.Call>, EnsforgeError.EnsforgeError> {
  const { state } = child
  const nameError = (reason: NameError.Reason) => new NameError.NameError({ reason, ...reader.context })
  const invalidExpiry = (detail: string) =>
    new InputError.InputError({ reason: new InputError.InvalidExpiry({ detail }), ...reader.context })

  if (changes.owner !== undefined) {
    return yield* nameError(
      new NameError.UnsupportedProtocol({
        operation: "owner",
        detail: "an ENSv2 subname's owner changes only through `Name.transfer`"
      })
    )
  }
  if (changes.fuses !== undefined) {
    return yield* nameError(
      new NameError.UnsupportedProtocol({ operation: "fuses", detail: "fuses are the NameWrapper's, on ENSv1" })
    )
  }
  if (changes.expiry !== undefined && state.expiry === null) {
    return yield* invalidExpiry("the subname never expires, and a registry cannot give it an expiry later")
  }
  if (changes.expiry !== undefined && state.expiry !== null && changes.expiry < state.expiry) {
    return yield* invalidExpiry(`the subname expires at ${state.expiry}, and an expiry is never reduced`)
  }

  const operations: ReadonlyArray<Operation> = [
    ...(changes.resolver === undefined ? [] : ["setResolver" as const]),
    ...(changes.expiry === undefined ? [] : ["renew" as const])
  ]
  yield* authorize(reader, child, signer, operations)

  // A registered ENSv2 name has a registry and a token.
  const registry = state.registry as Address
  const tokenId = state.tokenId as bigint

  return [
    ...(changes.resolver === undefined || nonZero(changes.resolver) === state.resolver
      ? []
      : [yield* setResolverCall(reader, child, changes.resolver)]),
    ...(changes.expiry === undefined || changes.expiry === state.expiry
      ? []
      : [V2Calls.renew(registry, tokenId, changes.expiry)])
  ]
})

/**
 * Fails with `PlanStale` when `route` rewrites the subname's record with the owner it has now, and an earlier write of
 * the same send changes that owner.
 *
 * @internal
 */
export const requireRouteKeepsOwner = (
  reader: Reader,
  { data: { parts }, planned }: Loaded,
  changes: Changes,
  route: UpdateRouteId
): Effect.Effect<void, EnsforgeError.EnsforgeError> => {
  const rewrites = route === "U1" || route === "U2"
    || (route === "U4" && (changes.resolver !== undefined || changes.fuses !== undefined))
  // `U2` keeps the NameWrapper as the registry owner, which a transfer of the token leaves in place.
  if (!rewrites || changes.owner !== undefined || (route === "U2" && planned.tokenMoves === true)) return Effect.void

  return requireSameOwner(reader, parts.name, planned)
}

// Reverts without a reason, found after planning: the route table decides again on the chain as it is now.
const routeExplainer =
  (options: Subname.update.Options): Explainer<EnsforgeError.EnsforgeError> =>
  ({ reader, plan, sender, context, revert }) => {
    const account = sender ?? context.account ?? plan.account
    const found = subnameReader(reader, options.name, operation)
    if (revert.errorName !== undefined || account === undefined || Result.isFailure(found)) return Effect.succeedNone

    const routeReader = { ...found.success.reader, context: { ...found.success.reader.context, account } }

    return Effect.gen(function*() {
      const subject = yield* load(routeReader, found.success.parts)
      const facts = yield* v1Facts(routeReader, subject, account, routeReader.context)
      if (facts === undefined) return Option.none()

      const changes = yield* readChanges(routeReader, subject.child, options)

      return Result.match(updateRoute(facts, changes), { onFailure: Option.some, onSuccess: () => Option.none() })
    }).pipe(Effect.orElseSucceed(() => Option.none()))
  }

/** @internal */
export const update = (options: Subname.update.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation,
    contractKind: "wrapper",
    explain: [routeExplainer(options)],
    plan: Effect.fnUntraced(function*(context) {
      const { parts, reader } = yield* Effect.fromResult(subnameReader(context.reader, options.name, operation))
      if (options.owner === undefined && options.resolver === undefined && options.expiry === undefined) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidArgument({
            argument: "options",
            detail: "pass at least one of `owner`, `resolver` or `expiry`"
          }),
          ...reader.context
        })
      }

      const signer = yield* senderOf(context, reader)
      const subject = yield* load(reader, parts)
      const { child } = subject
      // A subname ENS's registries do not hold may be in an L2 namespace, under a parent there or in ENS: a Basenames
      // or Linea subname changes on its L2, and another family's is its namespace's.
      if (child.kind === "available") {
        const { updateSubnamePlan } = yield* Effect.promise(() => import("../namespace/l2Subname.ts"))
        const l2 = yield* updateSubnamePlan(context, reader, parts.child, parts.parent, options)
        if (l2 !== null) return l2
      }

      const changes = yield* readChanges(reader, child, options)
      const touches = { names: [parts.child.name], addresses: [] }
      const planOf = (calls: ReadonlyArray<Plan.Call>, warnings: ReadonlyArray<Plan.Warning>) =>
        makePlan({
          operation,
          chainId: reader.chainId,
          account: context.account,
          steps: calls.length === 0 ? [] : [{ id: "update", description: "Update subname", calls }],
          warnings,
          touches
        })

      if (child.state.protocol === "v2") {
        yield* requireRegistered(reader, child)

        return planOf(yield* v2Update(reader, child, signer, changes), [])
      }

      const facts = nonZero(child.data.v1?.registryOwner) === null
        ? undefined
        : yield* v1Facts(reader, subject, signer, { ...reader.context, account: signer })
      if (facts === undefined) {
        return yield* new NameError.NameError({ reason: new NameError.NameNotRegistered({}), ...reader.context })
      }

      const route = yield* Effect.fromResult(updateRoute(facts, changes))
      yield* requireRouteKeepsOwner(reader, child, changes, route.id)

      return planOf(route.calls, route.warnings)
    }),
    value: () => undefined
  })
