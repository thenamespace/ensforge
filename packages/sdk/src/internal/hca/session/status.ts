import * as Effect from "effect/Effect"
import { type Address, isAddressEqual } from "viem"

import type * as Ensforge from "../../../Ensforge.ts"
import type * as EnsforgeError from "../../../EnsforgeError.ts"
import * as HcaError from "../../../HcaError.ts"
import type * as HcaSession from "../../../HcaSession.ts"
import { blockTimestamp } from "../../rpc/readContract.ts"
import * as Reader from "../../rpc/reader.ts"
import { readAccount } from "../account.ts"
import { type HcaContracts, requireHca } from "../deployment.ts"

/**
 * Why a stored session can no longer be used on the client's chain, or `undefined` when it can.
 *
 * **Details**
 *
 * Expiry follows the chain's clock, as the validator compares `validUntil` with the block timestamp. A session signed
 * under the other session domain fails the validator's signature check, so it is reported before the nonce is read.
 *
 * @internal
 */
export const sessionProblem = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  contracts: HcaContracts,
  session: HcaSession.Session,
  operation: string
): Effect.fn.Return<HcaSession.getStatus.Problem | undefined, EnsforgeError.EnsforgeError> {
  if (session.chainId !== ens.chain.id) return "chain"

  const reader = yield* Effect.fromResult(Reader.make(ens, {}, { operation, account: session.hca }))
  const now = yield* blockTimestamp(reader)
  if (BigInt(session.terms.validUntil) < now) return "expired"
  if (session.signingDomain !== contracts.sessionDomain) return "signing-domain"

  const account = yield* readAccount(ens, ens.chain.id, { address: session.hca })

  return account.sessionNonce === session.terms.sessionNonce ? undefined : "revoked"
})

/**
 * Fails with `HcaSessionInvalid` when `session` cannot authorize executions of `hca`: it belongs to another HCA (H2),
 * or `sessionProblem` finds a problem.
 *
 * @internal
 */
export const checkSession = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  contracts: HcaContracts,
  hca: Address,
  session: HcaSession.Session
): Effect.fn.Return<void, EnsforgeError.EnsforgeError> {
  const context = { operation: "Hca.route", chainId: ens.chain.id, account: hca }
  if (!isAddressEqual(session.hca, hca)) {
    return yield* new HcaError.HcaError({
      reason: new HcaError.HcaSessionInvalid({
        problem: "account",
        detail: `the session is for the HCA ${session.hca}, and the route sends as ${hca}`
      }),
      ...context
    })
  }

  const problem = yield* sessionProblem(ens, contracts, session, context.operation)
  if (problem !== undefined) {
    return yield* new HcaError.HcaError({ reason: new HcaError.HcaSessionInvalid({ problem }), ...context })
  }
})

/**
 * Whether a stored session can still authorize executions, and why not.
 *
 * @internal
 */
export const getStatus = Effect.fn("HcaSession.getStatus")(function*(
  ens: Ensforge.Ensforge,
  session: HcaSession.Session
): Effect.fn.Return<HcaSession.getStatus.Value, EnsforgeError.EnsforgeError> {
  const contracts = yield* Effect.fromResult(requireHca(ens, ens.chain.id))
  const problem = yield* sessionProblem(ens, contracts, session, "HcaSession.getStatus")

  return { valid: problem === undefined, problem: problem ?? null }
})
