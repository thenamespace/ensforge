import * as Effect from "effect/Effect"
import { zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Resolver from "../../Resolver.ts"
import type * as Write from "../../Write.ts"
import { load } from "../name/load.ts"
import { parts as toParts } from "../name/parts.ts"
import { requestedResolver, requireRegistered, setResolverCall } from "../name/write.ts"
import { authorize } from "../permission/check.ts"
import { permissionExplainer } from "../permission/explainer.ts"
import { make as makePlan } from "../plan/plan.ts"
import { make as makeWrite } from "../write/write.ts"

const operation = "Resolver.set"

/** @internal */
export const set = (options: Resolver.set.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation,
    contractKind: "registry",
    explain: [permissionExplainer(options.name, ["setResolver"])],
    plan: Effect.fnUntraced(function*(context) {
      const parts = yield* Effect.fromResult(toParts(options.name, { ...context.reader.context, operation }))
      const reader = { ...context.reader, context: { ...context.reader.context, operation, ensName: parts.name } }

      const loaded = yield* load(reader, parts)
      // A Basenames or Linea name is pointed at its resolver on its L2.
      if (loaded.kind === "available") {
        const { setResolverPlan } = yield* Effect.promise(() => import("../namespace/l2Write.ts"))
        const l2 = yield* setResolverPlan({ ...context, reader }, reader, parts, options)
        if (l2 !== null) return l2
      }
      yield* requireRegistered(reader, loaded)
      const resolver = options.resolver === null
        ? zeroAddress
        : yield* requestedResolver(reader, loaded, options.resolver, { allowNonContract: options.allowNonContract })
      // The route's account sends the call through `via`, so it is the one the registry checks.
      const sender = yield* context.sender
      if (sender !== undefined) yield* authorize(reader, loaded, sender, ["setResolver"])

      return makePlan({
        operation,
        chainId: reader.chainId,
        account: context.account,
        steps: [{
          id: "resolver",
          description: options.resolver === null ? "Remove resolver" : "Set resolver",
          calls: [yield* setResolverCall(reader, loaded, resolver)]
        }],
        touches: { names: [parts.name], addresses: [] }
      })
    }),
    value: () => undefined
  })
