import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as HcaError from "../../HcaError.ts"
import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import * as WalletError from "../../WalletError.ts"
import type * as Write from "../../Write.ts"
import { make as makePlan } from "../plan/plan.ts"
import { make, type PlanContext } from "../write/write.ts"
import { readAccount, readBalance } from "./account.ts"
import { balanceAfter, deployCall, executeByOwnerCall, valueOf } from "./calls.ts"
import { requireHca } from "./deployment.ts"

const operation = "Hca.execute"

const plan = Effect.fnUntraced(function*(
  context: PlanContext,
  calls: ReadonlyArray<Plan.Call>
): Effect.fn.Return<Plan.Plan, EnsforgeError.EnsforgeError> {
  const { ens, account, routed } = context
  const chainId = ens.chain.id
  if (calls.length === 0) {
    return yield* new PlanError.PlanError({
      reason: new PlanError.PlanInvalid({ detail: "Hca.execute needs at least one call" }),
      operation,
      chainId
    })
  }

  // A route runs the calls as the HCA itself (`Hca.route`), and deploys it when needed.
  if (routed) {
    return makePlan({
      operation,
      chainId,
      account,
      steps: [{ id: "execute", description: "Run calls as your HCA", calls }]
    })
  }

  if (account === undefined) {
    return yield* new WalletError.WalletError({
      reason: new WalletError.AccountNotFound({ detail: "Hca.execute runs as the signer's HCA: sign as its owner" }),
      operation,
      chainId
    })
  }

  const contracts = yield* Effect.fromResult(requireHca(ens, chainId))
  const hca = yield* readAccount(ens, chainId, { owner: account })
  // Writes before this one in the same send spend the balance first.
  const balance = valueOf(calls) === BigInt(0) ? BigInt(0) : balanceAfter(
    hca.address,
    Arr.flatMap(context.reader.earlier, (plan) => plan.calls),
    yield* readBalance(ens, chainId, hca.address)
  )

  return makePlan({
    operation,
    chainId,
    account,
    deploys: hca.deployed ? [] : [{ contract: "hca", address: hca.address }],
    steps: [
      ...(hca.deployed
        ? []
        : [{ id: "deploy", description: "Deploy your HCA", calls: [deployCall(contracts, account)] }]),
      { id: "execute", description: "Run calls as your HCA", calls: [executeByOwnerCall(hca.address, calls, balance)] }
    ]
  })
})

/**
 * `Hca.execute`: runs `calls` as the signer's HCA, in one atomic `executeByOwner` (batch mode only, never
 * delegatecall). Without a route the owner sends it, deploying the HCA first when needed; `via: Hca.route(…)` runs
 * it through the route's executor.
 *
 * @internal
 */
export const execute = (options: { readonly calls: ReadonlyArray<Plan.Call> }): Write.Write<void, HcaError.HcaError> =>
  make<void, EnsforgeError.EnsforgeError>({
    operation,
    options,
    plan: (context) => plan(context, options.calls),
    value: () => undefined
  }) as unknown as Write.Write<void, HcaError.HcaError>
