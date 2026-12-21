import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Address, encodeFunctionData, type Hex, isAddressEqual } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Registration from "../../Registration.ts"
import * as RegistrationError from "../../RegistrationError.ts"
import { make as makePlan } from "../plan/plan.ts"
import { blockTimestamp } from "../rpc/readContract.ts"
import type { Confirmed, PlanContext } from "../write/write.ts"
import { requireRegistrationContracts } from "./contracts.ts"
import { requireDuration } from "./duration.ts"
import { accountsOf } from "./input.ts"
import { ethNames } from "./names.ts"
import { paymentCalls, paymentTokenAddress } from "./payment.ts"
import { renewedNames } from "./receipts.ts"
import { referrerOf } from "./referrer.ts"
import { quoteRenewals, type RenewalLength, type RenewalQuote } from "./renewal.ts"

const operation = "Registration.renew"

// Bounds the gas of one `renewBatch` call.
const namesPerCall = 25

// A name renewed in grace by less than it has been expired stays expired, though the renewal is paid; a day of margin
// keeps it from expiring again at once (M4).
const graceMargin = BigInt(86_400)

/**
 * The quotes a renewal pays for, once checked: names already reaching `until` are left out with
 * `NAME_ALREADY_RENEWED` (L13), and each duration must leave its name registered for a day past `now` (M4).
 *
 * @internal
 */
export const renewalsDue = (
  quotes: ReadonlyArray<RenewalQuote>,
  options: { readonly now: bigint; readonly until: bigint | undefined; readonly context: EnsforgeError.Context }
): Result.Result<
  { readonly renewing: ReadonlyArray<RenewalQuote>; readonly warnings: ReadonlyArray<Plan.Warning> },
  EnsforgeError.EnsforgeError
> =>
  Result.gen(function*() {
    const { context, now, until } = options
    const reached = Arr.filter(quotes, (quote) => until !== undefined && quote.duration === BigInt(0))
    const renewing = Arr.filter(quotes, (quote) => !reached.includes(quote))
    if (renewing.length === 0) {
      return yield* Result.fail(
        new NameError.NameError({
          reason: new NameError.NameAlreadyRenewed({ detail: "every name already expires at or after `until`" }),
          ...context
        })
      )
    }

    for (const quote of renewing) {
      yield* requireDuration(quote.duration, until === undefined ? "duration" : "until", context)
      const minimum = now + graceMargin + BigInt(1) - quote.expiry
      if (quote.duration < minimum) {
        return yield* Result.fail(
          new RegistrationError.RegistrationError({
            reason: new RegistrationError.DurationTooShort({
              duration: quote.duration,
              detail:
                `${quote.name} would still be expired, or expire within a day; renew it for at least ${minimum} seconds`
            }),
            ...context,
            ensName: quote.name
          })
        )
      }
    }

    return {
      renewing,
      warnings: reached.length === 0 ? [] : [{
        code: "NAME_ALREADY_RENEWED",
        message: `${Arr.join(Arr.map(reached, (quote) => quote.name), ", ")} already expire at or after \`until\`, so `
          + "they are not renewed again"
      }]
    }
  })

/**
 * The steps of a renewal: the approvals, then one step per `renew` or `renewBatch` call of at most 25 names, per
 * route. Each call is its own step, so a resumed plan skips the ones mined instead of renewing their names twice (L6).
 * Step ids are `renew:v2:0`, `renew:v1:0`, …, or `renew` alone.
 *
 * @internal
 */
export const renewSteps = (
  renewing: ReadonlyArray<RenewalQuote>,
  options: { readonly approvals: ReadonlyArray<Plan.Call>; readonly token: Address; readonly referrer: Hex }
): ReadonlyArray<Plan.Step> => {
  const routes = Arr.groupBy(renewing, (quote) => quote.route)
  const calls = Arr.flatMap(["v2-registrar", "v1-renewer"] as const, (route) => {
    const group = routes[route] ?? []

    return Arr.map(Arr.chunksOf(group, namesPerCall), (chunk, index) => {
      const data = Arr.map(
        chunk,
        (quote) => ({ label: quote.label, duration: quote.duration, referrer: options.referrer })
      )
      const [single] = data

      return {
        id: `renew:${route === "v1-renewer" ? "v1" : "v2"}:${index}`,
        call: {
          to: chunk[0].spender,
          data: data.length === 1 && single !== undefined
            ? encodeFunctionData({ abi: Abis.v2.ethRegistrar, functionName: "renew", args: [single, options.token] })
            : encodeFunctionData({
              abi: Abis.v2.ethRegistrar,
              functionName: "renewBatch",
              args: [data, options.token]
            }),
          value: BigInt(0)
        }
      }
    })
  })

  return [
    ...(options.approvals.length === 0
      ? []
      : [{ id: "approve", description: "Approve payment", calls: options.approvals }]),
    ...Arr.map(
      calls,
      ({ call, id }) => ({ id: calls.length === 1 ? "renew" : id, description: "Renew", calls: [call] })
    )
  ]
}

/**
 * The plan of `Registration.renew`.
 *
 * @internal
 */
export const plan = Effect.fnUntraced(function*(
  options: Registration.renew.Options,
  context: PlanContext
): Effect.fn.Return<Plan.Plan, EnsforgeError.EnsforgeError> {
  const reader = { ...context.reader, context: { ...context.reader.context, operation } }
  // The account that sends `renew` pays: the signer, or the route's account.
  const { sender: payer, signer } = yield* accountsOf(context, reader.context)
  const { names, warnings } = yield* Effect.fromResult(ethNames(options.names, reader.context))
  const referrer = yield* Effect.fromResult(referrerOf(options.referrer, reader.context))
  const length: RenewalLength = options.until === undefined
    ? { duration: yield* Effect.fromResult(requireDuration(options.duration, "duration", reader.context)) }
    : { until: options.until }
  const contracts = yield* requireRegistrationContracts(reader)
  const token = yield* Effect.fromResult(paymentTokenAddress(contracts, options.paymentToken, reader.context))
  const now = yield* blockTimestamp(reader)
  if (length.until !== undefined && length.until <= now) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidExpiry({ detail: "`until` must be after the chain's current time" }),
      ...reader.context
    })
  }

  // Each route's price read enforces its own oracle's payment tokens (`PaymentTokenNotSupported`).
  const quotes = yield* quoteRenewals(reader, contracts, { names, token, length })
  const due = yield* Effect.fromResult(renewalsDue(quotes, { now, until: length.until, context: reader.context }))
  const total = Arr.reduce(due.renewing, BigInt(0), (sum, quote) => sum + quote.amount)
  // Renewal approvals are exact (L7): a renewal has no premium to move its price.
  const routed = !isAddressEqual(payer, signer)
  const approvals = Arr.flatten(
    yield* Effect.forEach(
      Object.values(Arr.groupBy(due.renewing, (quote) => quote.spender)),
      (group) =>
        paymentCalls(reader, {
          payer,
          token,
          spender: group[0].spender,
          amount: Arr.reduce(group, BigInt(0), (sum, quote) => sum + quote.amount),
          required: total,
          ...(routed ? { funder: signer } : {})
        }),
      { concurrency: "unbounded" }
    )
  )

  return makePlan({
    operation,
    chainId: reader.chainId,
    account: signer,
    steps: renewSteps(due.renewing, { approvals, token, referrer }),
    warnings: [...warnings, ...due.warnings],
    requirements: [{ kind: "balance", amount: total, token, ...(routed ? { account: payer } : {}) }],
    touches: { names: Arr.map(due.renewing, (quote) => quote.name), addresses: [] }
  })
})

/**
 * What `Registration.renew` returns once sent.
 *
 * @internal
 */
export const confirmed = (
  { reader, receipts }: Confirmed<Registration.renew.Output>
): Effect.Effect<Registration.renew.Output, EnsforgeError.EnsforgeError> => renewedNames(reader, receipts)
