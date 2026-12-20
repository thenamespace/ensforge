import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

import type { Address } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import { fromRevert, type Reverted, revertOf } from "../errors/revert.ts"
import type { ContractKind } from "../errors/revertMap.ts"
import type { Reader } from "../rpc/reader.ts"
import { offchainWriteRefusal } from "./offchain.ts"
import { staleTransfer } from "./stale.ts"

/**
 * What an explainer sees: the revert, the plan that reverted, a reader on the plan's chain, the account the plan's
 * calls ran as, and the context the explanation should carry.
 *
 * @internal
 */
export interface ExplainInput {
  readonly revert: Reverted
  readonly plan: Plan.Plan
  readonly reader: Reader
  /** The route's account when a route sent the plan (`Write.via` with `sender`), else `undefined`: the signer's. */
  readonly sender: Address | undefined
  readonly context: EnsforgeError.Context
  /** The error the revert was translated into without explanation, the cause an explanation keeps. */
  readonly error: EnsforgeError.EnsforgeError
}

/**
 * Turns a revert into the error that says why it happened, or `None` to leave it to the next explainer. Explainers
 * read the chain to find out, and never fail: a read that fails leaves the revert unexplained.
 *
 * @internal
 */
export type Explainer<E> = (input: ExplainInput) => Effect.Effect<Option.Option<E>>

/**
 * How a write's reverts are explained: its own explainers, the kind of contract its calls go to, and the route's
 * account, which the pre-sign checks also used.
 *
 * @internal
 */
export interface Explanation {
  readonly explainers: ReadonlyArray<Explainer<EnsforgeError.EnsforgeError>>
  readonly contractKind: ContractKind | undefined
  readonly sender?: Effect.Effect<Address | undefined, EnsforgeError.EnsforgeError> | undefined
}

/**
 * The error a failed send or simulation reports. A revert is explained in order: the write's own explainers, a stale
 * token id (`PlanStale`), a resolver that takes writes off-chain (`ResolverOffchain`, resolver writes only), then the
 * revert map with the write's contract kind. Anything else, and a revert none of them explains, stays as it is.
 *
 * @internal
 */
export const explain = Effect.fnUntraced(function*(
  error: EnsforgeError.EnsforgeError,
  plan: Plan.Plan,
  reader: Reader,
  explanation: Explanation
): Effect.fn.Return<EnsforgeError.EnsforgeError> {
  const revert = revertOf(error)
  if (revert === undefined) return error

  const context: EnsforgeError.Context = {
    operation: error.operation,
    ensName: error.ensName,
    chainId: error.chainId,
    account: error.account,
    contract: error.contract,
    functionName: error.functionName,
    planId: plan.id,
    step: error.step
  }
  // A route's sender is asked once per send and cached; one that fails now leaves the signer to explain for.
  const sender = explanation.sender === undefined || explanation.explainers.length === 0
    ? undefined
    : yield* explanation.sender.pipe(Effect.orElseSucceed(() => undefined))
  const input: ExplainInput = { revert, plan, reader, sender, context, error }
  const explainers: ReadonlyArray<Explainer<EnsforgeError.EnsforgeError>> = [
    ...explanation.explainers,
    staleTransfer,
    ...(explanation.contractKind === "resolver" ? [offchainWriteRefusal] : [])
  ]
  for (const explainer of explainers) {
    const explained = yield* explainer(input)
    if (Option.isSome(explained)) return explained.value
  }

  // The translation without a contract kind could not name resolver or registry roles.
  return explanation.contractKind === undefined
    ? error
    : fromRevert(revert, { contract: revert.contract, contractKind: explanation.contractKind, cause: error }, context)
})
