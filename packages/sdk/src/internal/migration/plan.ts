import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Migration from "../../Migration.ts"
import type * as Plan from "../../Plan.ts"
import * as WalletError from "../../WalletError.ts"
import type * as Write from "../../Write.ts"
import { invalidName } from "../name/normalize.ts"
import { parts } from "../name/parts.ts"
import { make as makePlan } from "../plan/plan.ts"
import { plan as renewalPlan } from "../registration/renewPlan.ts"
import { make as makeWrite } from "../write/write.ts"
import { inspectAll, requireEligible } from "./eligibility.ts"
import { explainer } from "./explain.ts"
import { planManager } from "./manager.ts"
import type { Context, Contribution, Expectation } from "./model.ts"
import { planMoves } from "./moves.ts"
import { newOwner, requireReceiver, requireTargets } from "./recipient.ts"
import { planResolver } from "./resolverStep.ts"
import { planResumed } from "./resume.ts"
import { assembleSteps } from "./steps.ts"
import { planRecreation } from "./subnames.ts"
import { verify } from "./verify.ts"

const operation = "Migration.migrate"

// What a planned migration returns and checks once sent, beside its plan: `value` and `confirmed` read only the plan.
const planned = new WeakMap<
  Plan.Plan,
  { readonly output: Migration.Output; readonly expectations: ReadonlyArray<Expectation> }
>()

/** @internal */
export const migrate = (
  options: Migration.migrate.Options
): Write.Write<Migration.Output, EnsforgeError.EnsforgeError> =>
  makeWrite<Migration.Output, EnsforgeError.EnsforgeError>({
    operation,
    options,
    contractKind: "registrar",
    explain: [explainer],
    plan: Effect.fnUntraced(function*(planContext) {
      const reader = { ...planContext.reader, context: { ...planContext.reader.context, operation } }
      const signer = planContext.account
      if (signer === undefined) {
        return yield* new WalletError.WalletError({
          reason: new WalletError.AccountNotFound({ detail: "a migration moves the signer's names" }),
          ...reader.context
        })
      }
      const sender = (yield* planContext.sender) ?? signer
      const { names: given } = options
      const inputs: ReadonlyArray<Migration.NameInput> = typeof given === "string" || "name" in given ? [given] : given
      if (inputs.length === 0) return yield* invalidName(given, { detail: "no names were given" }, reader.context)
      yield* requireTargets(reader, options)

      const inputOf = new Map<string, Migration.NameInput>()
      for (const input of inputs) {
        const named = yield* Effect.fromResult(parts(typeof input === "string" ? input : input.name, reader.context))
        inputOf.set(named.name, input)
      }

      // Parents first: a locked child migrates into the WrapperRegistry its parent gets.
      const inspections = yield* inspectAll(reader, inputs, {
        account: signer,
        resolver: options.resolver,
        migrateParents: options.migrateParents === true,
        resume: options.resume === true
      })
      yield* requireEligible(inspections, { resume: options.resume === true, renewing: options.renew !== undefined })
      // The registry mints with an ERC-1155 acceptance check: a refusing owner would revert the irreversible transfer.
      yield* requireReceiver(reader, inspections, { owner: options.owner, signer })
      const context: Context = { reader, sender, signer, routed: planContext.routed, options, inspections }

      const perName = yield* Effect.forEach(inspections, (inspection) => {
        const input = inputOf.get(inspection.status.name) ?? inspection.status.name
        const planners = inspection.status.status === "migrated"
          ? [planResumed, planResolver, planManager]
          : [planResolver, planRecreation, planManager]

        return Effect.map(
          Effect.forEach(planners, (planner) => planner(context, inspection, input)),
          (contributions) => ({ inspection, contributions })
        )
      })
      const merged = Arr.map(perName, ({ contributions, inspection }) => ({
        inspection,
        expectation: Arr.reduce(contributions, {
          name: inspection.status.name,
          owner: newOwner(options, inspection, signer),
          resolver: null,
          subregistry: null,
          records: undefined,
          subnames: []
        } as Expectation, (all, part) => ({ ...all, ...part.expectation }))
      }))
      const moves = yield* planMoves(
        context,
        Arr.filter(merged, (entry) => entry.inspection.status.status !== "migrated")
      )
      const contributions: ReadonlyArray<Contribution> = [
        ...Arr.flatMap(perName, (entry) => entry.contributions),
        moves
      ]

      // Names in grace renew first: their tokens move only once they are registered again.
      const inGrace = Arr.filter(inspections, (inspection) => inspection.inGrace)
      const renewal = options.renew === undefined || inGrace.length === 0 ? undefined : yield* renewalPlan({
        names: Arr.map(inGrace, (inspection) => inspection.status.name),
        duration: options.renew.duration,
        paymentToken: options.renew.paymentToken
      }, planContext)
      const names = Arr.map(inspections, (inspection) => inspection.status.name)
      const { steps, warnings } = yield* Effect.fromResult(
        assembleSteps(Arr.flatMap(contributions, (each) => each.parts), {
          names,
          routed: planContext.routed,
          context: reader.context
        })
      )

      const expectations = Arr.map(merged, (entry) => entry.expectation)
      const plan = makePlan({
        operation,
        chainId: reader.chainId,
        account: signer,
        steps: [...(renewal?.steps ?? []), ...steps],
        deploys: Arr.flatMap(contributions, (contribution) => contribution.deploys),
        warnings: [...(renewal?.warnings ?? []), ...Arr.flatMap(contributions, (part) => part.warnings), ...warnings],
        requirements: renewal?.requirements,
        touches: { names, addresses: [] }
      })
      planned.set(plan, {
        expectations,
        output: {
          names: Arr.map(expectations, (expected, index) => ({
            name: expected.name,
            owner: expected.owner,
            registry: inspections[index]?.status.after.registry ?? zeroAddress,
            resolver: expected.resolver
          })),
          leftBehind: Arr.flatMap(contributions, (contribution) => contribution.leftBehind)
        }
      })

      return plan
    }),
    value: (plan) => planned.get(plan)?.output ?? { names: [], leftBehind: [] },
    // After the last step, each name's ENSv2 state is read back against what the plan expected (D11.4).
    // It also tells the registry of a locked child, which its parent's migration creates in the same plan.
    confirmed: ({ plan, reader, value }) =>
      Effect.map(verify(reader, planned.get(plan)?.expectations ?? []), (observations) => ({
        ...value,
        names: Arr.map(value.names, (each, index) => ({
          ...each,
          registry: observations[index]?.registry ?? each.registry
        }))
      }))
  })
