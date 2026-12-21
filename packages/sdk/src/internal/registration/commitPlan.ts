import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as BigInt_ from "effect/BigInt"
import * as Effect from "effect/Effect"
import type { Hex } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Registration from "../../Registration.ts"
import * as RegistrationError from "../../RegistrationError.ts"
import { make as makePlan } from "../plan/plan.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Confirmed, PlanContext } from "../write/write.ts"
import { drawSecret } from "./commitment.ts"
import { requireV2 } from "./contracts.ts"
import { accountsOf, requireSecret } from "./input.ts"
import { prepareRegistration } from "./prepare.ts"
import { commitCall, pendingCommitments } from "./steps.ts"

const operation = "Registration.commit"

// The secret each plan drew: `value` reads it back, and `Plan` stays plain data.
const secrets = new WeakMap<Plan.Plan, { readonly secret: Hex; readonly commitments: ReadonlyArray<Hex> }>()

/**
 * The plan of `Registration.commit`.
 *
 * @internal
 */
export const plan = Effect.fnUntraced(function*(
  options: Registration.RegisterOptions,
  context: PlanContext
): Effect.fn.Return<Plan.Plan, EnsforgeError.EnsforgeError> {
  const reader = { ...context.reader, context: { ...context.reader.context, operation } }
  // Resolver addresses in the commitments come from the account that will send `register`.
  const accounts = yield* accountsOf(context, reader.context)
  const secret = options.secret === undefined
    ? yield* drawSecret
    : yield* Effect.fromResult(requireSecret(options.secret, reader.context))
  const registration = yield* prepareRegistration(reader, options, { ...accounts, secret })
  const { toCommit, warnings } = pendingCommitments(registration.names, registration)
  const [kept] = registration.names
  if (toCommit.length === 0 && kept !== undefined) {
    return yield* new RegistrationError.RegistrationError({
      reason: new RegistrationError.CommitmentExists({
        commitment: kept.commitment,
        readyAt: Arr.reduce(registration.names, BigInt(0), (latest, name) => BigInt_.max(latest, name.committedAt))
          + registration.minCommitmentAge,
        detail: "register with the same options and secret"
      }),
      ...reader.context
    })
  }

  const plan = makePlan({
    operation,
    chainId: reader.chainId,
    account: accounts.signer,
    steps: [{
      id: "commit",
      description: "Commit to the names",
      calls: Arr.map(toCommit, (name) => commitCall(registration.registrar, name))
    }],
    warnings: [...registration.warnings, ...warnings]
  })
  secrets.set(plan, { secret, commitments: Arr.map(toCommit, (name) => name.commitment) })

  return plan
})

/**
 * What `Registration.commit` returns once sent. The registrar takes a commitment `MIN_COMMITMENT_AGE` after the
 * block that recorded it.
 *
 * @internal
 */
export const confirmed = Effect.fnUntraced(function*(
  { plan: own, reader }: Confirmed<Registration.commit.Output>
): Effect.fn.Return<Registration.commit.Output, EnsforgeError.EnsforgeError> {
  const { commitments = [], secret = "0x" } = secrets.get(own) ?? {}
  const v2 = yield* requireV2(reader)
  const registrar = { address: v2.contracts.ethRegistrar, abi: Abis.v2.ethRegistrar } as const
  const { committedAt, minAge } = yield* Effect.all({
    committedAt: Effect.forEach(
      commitments,
      (commitment) => readContract(reader, { ...registrar, functionName: "commitmentAt", args: [commitment] }),
      {
        concurrency: "unbounded"
      }
    ),
    minAge: readContract(reader, { ...registrar, functionName: "MIN_COMMITMENT_AGE" })
  }, { concurrency: "unbounded" })

  return { secret, commitments, readyAt: Arr.reduce(committedAt, BigInt(0), BigInt_.max) + minAge }
})
