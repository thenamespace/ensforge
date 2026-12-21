import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import type { Address } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as NameError from "../../NameError.ts"
import type * as Subname from "../../Subname.ts"
import type * as Write from "../../Write.ts"
import { nonZero } from "../address.ts"
import { requireRegistered } from "../name/write.ts"
import { authorize } from "../permission/check.ts"
import { make as makePlan } from "../plan/plan.ts"
import type { Explainer } from "../write/explain.ts"
import { make as makeWrite } from "../write/write.ts"
import { requireNoSubnames } from "./children.ts"
import { load, senderOf, subnameReader, v1Facts } from "./load.ts"
import { removeRoute } from "./v1Remove.ts"
import * as V2Calls from "./v2Calls.ts"

const operation = "Subname.remove"

// Reverts without a reason, found after planning: the route table decides again on the chain as it is now, so a refusal
// that appeared in between reads as the planner's would.
const routeExplainer =
  (name: string): Explainer<EnsforgeError.EnsforgeError> => ({ reader, plan, sender, context, revert }) => {
    const account = sender ?? context.account ?? plan.account
    const found = subnameReader(reader, name, operation)
    if (revert.errorName !== undefined || account === undefined || Result.isFailure(found)) return Effect.succeedNone

    const routeReader = { ...found.success.reader, context: { ...found.success.reader.context, account } }

    return Effect.gen(function*() {
      const subject = yield* load(routeReader, found.success.parts)
      const facts = yield* v1Facts(routeReader, subject, account, routeReader.context)
      if (facts === undefined) return Option.none()

      return Result.match(removeRoute(facts), { onFailure: Option.some, onSuccess: () => Option.none() })
    }).pipe(Effect.orElseSucceed(() => Option.none()))
  }

/** @internal */
export const remove = (options: Subname.remove.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation,
    contractKind: "wrapper",
    explain: [routeExplainer(options.name)],
    plan: Effect.fnUntraced(function*(context) {
      const { parts, reader } = yield* Effect.fromResult(subnameReader(context.reader, options.name, operation))
      const signer = yield* senderOf(context, reader)
      const subject = yield* load(reader, parts)
      const { child } = subject
      // A subname ENS's registries do not hold may be in an L2 namespace, under a parent there or in ENS: a Basenames
      // or Linea subname is removed on its L2, and another family's is its namespace's.
      if (child.kind === "available") {
        const { removeSubnamePlan } = yield* Effect.promise(() => import("../namespace/l2Subname.ts"))
        const l2 = yield* removeSubnamePlan(context, reader, parts.child, parts.parent)
        if (l2 !== null) return l2
      }

      const touches = { names: [parts.child.name], addresses: [] }

      if (child.state.protocol === "v2") {
        yield* requireRegistered(reader, child)
        yield* authorize(reader, child, signer, ["unregister"])

        return makePlan({
          operation,
          chainId: reader.chainId,
          account: context.account,
          steps: [{
            id: "remove",
            description: "Remove subname",
            // A registered ENSv2 name has a registry and a token.
            calls: [V2Calls.unregister(child.state.registry as Address, child.state.tokenId as bigint)]
          }],
          touches
        })
      }

      if (nonZero(child.data.v1?.registryOwner) === null) {
        return yield* new NameError.NameError({ reason: new NameError.NameNotRegistered({}), ...reader.context })
      }
      const facts = yield* v1Facts(reader, subject, signer, { ...reader.context, account: signer })
      if (facts === undefined) {
        return yield* new NameError.NameError({ reason: new NameError.NameNotRegistered({}), ...reader.context })
      }

      const route = yield* Effect.fromResult(removeRoute(facts))
      const warnings = yield* requireNoSubnames(reader, parts.child.name, options.allowOrphanedSubnames === true)

      return makePlan({
        operation,
        chainId: reader.chainId,
        account: context.account,
        // One step: R5's wrap-then-delete must never leave the subname wrapped to the signer alone.
        steps: [{
          id: "remove",
          description: "Remove subname",
          calls: route.calls,
          ...(route.calls.length > 1 ? { atomic: true } : {})
        }],
        warnings: [...route.warnings, ...warnings],
        touches
      })
    }),
    value: () => undefined
  })
