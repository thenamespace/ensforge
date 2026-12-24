import * as Effect from "effect/Effect"
import { zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Records from "../../Records.ts"
import type * as Resolver from "../../Resolver.ts"
import type * as Write from "../../Write.ts"
import { load } from "../name/load.ts"
import { parts as toParts } from "../name/parts.ts"
import { requestedResolver, requireRegistered, setResolverCall } from "../name/write.ts"
import { authorize } from "../permission/check.ts"
import { permissionExplainer } from "../permission/explainer.ts"
import { make as makePlan } from "../plan/plan.ts"
import { make as makeWrite } from "../write/write.ts"
import { recordsToCopy } from "./recordCopy.ts"

const operation = "Resolver.set"

/** @internal */
export const set = (options: Resolver.set.Options): Write.Write<void, EnsforgeError.EnsforgeError> => {
  const records = options.records ?? "keep"
  // What `Records.set` writes for a copy or a clear; a copy adds the records it reads when it plans.
  const recordsOptions: Records.set.Options | undefined = records === "keep" || options.resolver === null
    ? undefined
    : { name: options.name, resolver: options.resolver, ...(records === "clear" ? { clear: true } : {}) }

  return makeWrite({
    options,
    operation,
    // A copy or clear writes on the new resolver too, which `Records.set` plans and explains.
    contractKind: records === "keep" ? "registry" : "resolver",
    explain: [
      recordsOptions === undefined
        ? permissionExplainer(options.name, ["setResolver"])
        : (input) =>
          Effect.flatMap(
            Effect.promise(() => import("../records/set.ts")),
            (planner) => planner.explainRevert(recordsOptions)(input)
          )
    ],
    plan: Effect.fnUntraced(function*(context) {
      const parts = yield* Effect.fromResult(toParts(options.name, { ...context.reader.context, operation }))
      if (records !== "keep" && options.resolver === null) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidArgument({
            argument: "records",
            input: records,
            detail: "removing a resolver leaves no resolver to copy records to or clear; use `records: \"keep\"`"
          }),
          ...context.reader.context,
          operation,
          ensName: parts.name
        })
      }
      if (recordsOptions !== undefined) {
        // `Records.set` writes the records on the new resolver before the name points at it, so the name never
        // resolves to an empty profile, and refuses a resolver the signer may not write before signing.
        const planner = yield* Effect.promise(() => import("../records/set.ts"))
        const allowIncomplete = options.allowIncompleteRecords === true

        return yield* planner.plan(recordsOptions, context, {
          operation,
          copy: records === "copy"
            ? (reader, from, to) => recordsToCopy(reader, { from, to }, parts, allowIncomplete)
            : undefined
        })
      }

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
}
