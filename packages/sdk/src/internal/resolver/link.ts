import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { encodeFunctionData, type Hex } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Resolver from "../../Resolver.ts"
import type * as Write from "../../Write.ts"
import { load } from "../name/load.ts"
import { parts as toParts } from "../name/parts.ts"
import { requireRegistered } from "../name/write.ts"
import { authorize } from "../permission/check.ts"
import { permissionExplainer } from "../permission/explainer.ts"
import type { RecordOperation } from "../permission/records.ts"
import { make as makePlan } from "../plan/plan.ts"
import { readContract } from "../rpc/readContract.ts"
import { make as makeWrite } from "../write/write.ts"
import { requirePermissionedResolver } from "./permissioned.ts"

const operation = "Resolver.link"

// Unlinking points the name at record 0, which reads the resolver's default record (the root name's); one setter then
// gives the name a fresh, empty record of its own, as the ENS app does.
const operationsOf = (to: Resolver.link.Options["to"]): ReadonlyArray<RecordOperation> =>
  to === null ? [{ record: "link" }, { record: "text", key: "description" }] : [{ record: "link" }]

/** @internal */
export const link = (options: Resolver.link.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation,
    contractKind: "resolver",
    explain: [permissionExplainer(options.name, operationsOf(options.to))],
    plan: Effect.fnUntraced(function*(context) {
      const parts = yield* Effect.fromResult(toParts(options.name, { ...context.reader.context, operation }))
      const reader = { ...context.reader, context: { ...context.reader.context, operation, ensName: parts.name } }

      const loaded = yield* load(reader, parts)
      yield* requireRegistered(reader, loaded)
      const resolver = yield* requirePermissionedResolver(reader, loaded, "record links")
      const permissioned = { address: resolver, abi: Abis.v2.permissionedResolver, contractKind: "resolver" } as const
      const unknownTarget = (input: unknown) =>
        new InputError.InputError({
          reason: new InputError.InvalidArgument({
            argument: "to",
            input,
            detail: "the target has no records on the name's resolver"
          }),
          ...reader.context,
          contract: resolver
        })

      const { to } = options
      let data: Hex
      if (to === null) {
        data = encodeFunctionData({
          abi: Abis.v2.permissionedResolver,
          functionName: "multicall",
          args: [[
            encodeFunctionData({
              abi: Abis.v2.permissionedResolver,
              functionName: "linkToRecord",
              args: [parts.dns, BigInt(0)]
            }),
            encodeFunctionData({
              abi: Abis.v2.permissionedResolver,
              functionName: "setText",
              args: [parts.dns, "description", ""]
            })
          ]]
        })
      } else if (typeof to === "string") {
        // The contract reverts for a target without records too; checking first gives a clearer error.
        const target = yield* Effect.fromResult(toParts(to, reader.context))
        const recordId = yield* readContract(reader, {
          ...permissioned,
          functionName: "getRecordId",
          args: [target.node]
        })
        if (recordId === BigInt(0)) return yield* unknownTarget(to)

        data = encodeFunctionData({
          abi: Abis.v2.permissionedResolver,
          functionName: "linkToNode",
          args: [parts.dns, target.node]
        })
      } else {
        const count = yield* readContract(reader, { ...permissioned, functionName: "getRecordCount" })
        if (to.recordId < BigInt(1) || to.recordId > count) return yield* unknownTarget(to.recordId)

        data = encodeFunctionData({
          abi: Abis.v2.permissionedResolver,
          functionName: "linkToRecord",
          args: [parts.dns, to.recordId]
        })
      }

      const sender = yield* context.sender
      if (sender !== undefined) yield* authorize(reader, loaded, sender, operationsOf(to))

      return makePlan({
        operation,
        chainId: reader.chainId,
        account: context.account,
        steps: [{
          id: "link",
          description: to === null ? "Unlink records" : "Link records",
          calls: [{ to: resolver, data, value: BigInt(0) }]
        }],
        touches: { names: [parts.name], addresses: [] }
      })
    }),
    value: () => undefined
  })
