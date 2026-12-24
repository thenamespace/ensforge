import * as Effect from "effect/Effect"
import type { Account, Address } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import type * as Write from "../../Write.ts"
import { addressOf } from "../ensforge/wallet.ts"
import { latestClient } from "../plan/latestClient.ts"
import { merge } from "../plan/plan.ts"
import { isPlan } from "../plan/schema.ts"
import { make as makeReader } from "../rpc/reader.ts"
import type { Explanation } from "./explain.ts"
import { context as routeContext, routeOf } from "./route.ts"
import { type Confirmed, definitionOf } from "./write.ts"

/**
 * What the pipeline takes: a write, writes to send as one plan, or a plan prepared before.
 */
export type Input = Write.Write.Any | Plan.Plan | ReadonlyArray<Write.Write.Any>

/**
 * A plan ready to simulate or send, the value its writes return, and how its reverts are explained.
 *
 * @internal
 */
export interface Prepared {
  readonly plan: Plan.Plan
  readonly value: unknown
  readonly explanation: Explanation
  /** Reads the value again from the receipts, for writes whose value only they know (`Definition.confirmed`). */
  readonly confirm?:
    | ((input: Omit<Confirmed<unknown>, "value" | "plan">) => Effect.Effect<unknown, EnsforgeError.EnsforgeError>)
    | undefined
}

const noExplanation: Explanation = { explainers: [], contractKind: undefined }

/**
 * Plans the input for `account`, through `via` when given. A tuple runs every planner in order, each with the plans
 * before it, then merges the plans (`Plan.merge`), and its value is the tuple of each write's value. A plan is taken as
 * it is.
 *
 * **Details**
 *
 * - Planners read at the latest block, whatever the client's `blockTag`: that is the state the plan lands on.
 * - A route's `sender` is asked at most once, when a planner reads `context.sender`.
 * - A route's `prepare` rewrites the merged plan, which keeps its id.
 * - A route may send a plan on another chain than the client's only when every write allows it
 *   (`routesOnOtherChains`); otherwise `UnsupportedOnDeployment`.
 *
 * @internal
 */
export const planInput = Effect.fnUntraced(function*(
  client: Ensforge.Ensforge,
  input: Input,
  signer: Account | Address | undefined,
  via: Write.Write.Via<unknown> | undefined
): Effect.fn.Return<Prepared, EnsforgeError.EnsforgeError> {
  if (isPlan(input)) return { plan: input, value: undefined, explanation: noExplanation }

  const ens = latestClient(client)
  const account = addressOf(signer)
  const tuple = Array.isArray(input)
  const writes: ReadonlyArray<Write.Write.Any> = tuple ? input : [input]
  const definitions = writes.map(definitionOf)
  const operation = definitions.map((definition) => definition.operation).join("+")
  const route = via === undefined ? undefined : routeOf(via)
  const { sender } = route ?? {}
  const reader = yield* Effect.fromResult(makeReader(ens, {}, { operation, account }))
  const routedSender = sender === undefined ? Effect.succeed(account) : yield* Effect.cached(
    Effect.flatMap(routeContext(ens, ens.chain.id, signer), (context) => sender(context, ens))
  )

  const context = { ens, account, sender: routedSender, routed: route?.send !== undefined }
  const plans: Array<Plan.Plan> = []
  for (const definition of definitions) {
    plans.push(yield* definition.plan({ ...context, reader: { ...reader, earlier: [...plans] } }))
  }
  const [first, ...rest] = plans
  if (first === undefined) {
    return yield* new PlanError.PlanError({
      reason: new PlanError.PlanInvalid({ detail: "there are no writes to send" }),
      operation: "Write.send"
    })
  }

  const merged = tuple ? yield* Effect.fromResult(merge([first, ...rest])) : first
  if (
    route !== undefined && merged.chainId !== ens.chain.id
    && !definitions.every((definition) => definition.routesOnOtherChains === true)
  ) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({
        feature: "Sending through a route (`via`) on another chain",
        detail: `routes send on chain ${ens.chain.id}; send the write without \`via\``
      }),
      operation,
      chainId: merged.chainId
    })
  }

  const plan = route?.prepare === undefined ? merged : {
    ...(yield* Effect.flatMap(
      routeContext(ens, merged.chainId, signer),
      (viaContext) => route.prepare?.(merged, viaContext, ens) ?? Effect.succeed(merged)
    )),
    id: merged.id
  }
  const values = definitions.map((definition, index) => definition.value(plans[index] ?? first))
  const kinds = new Set(definitions.map((definition) => definition.contractKind))
  const confirm = definitions.every((definition) => definition.confirmed === undefined)
    ? undefined
    : (input: Omit<Confirmed<unknown>, "value" | "plan">) =>
      Effect.map(
        Effect.forEach(definitions, (definition, index) =>
          definition.confirmed === undefined
            ? Effect.succeed(values[index])
            : definition.confirmed({ ...input, plan: plans[index] ?? first, value: values[index] })),
        (confirmed) => tuple ? confirmed : confirmed[0]
      )

  return {
    plan,
    value: tuple ? values : values[0],
    confirm,
    explanation: {
      explainers: definitions.flatMap((definition) => definition.explain ?? []),
      // One kind names roles right for every call; writes to different kinds keep the kindless translation.
      contractKind: kinds.size === 1 ? [...kinds][0] : undefined,
      sender: sender === undefined ? undefined : routedSender
    }
  }
})
