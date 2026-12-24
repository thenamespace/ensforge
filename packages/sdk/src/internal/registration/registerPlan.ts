import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Hex, isAddressEqual } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Registration from "../../Registration.ts"
import { make as makePlan } from "../plan/plan.ts"
import { recordCalls, resolverCall } from "../records/write/calls.ts"
import { readWriteTarget } from "../records/write/profiles.ts"
import { type ReverseCalls, reverseCalls } from "../reverse/plan.ts"
import type { Confirmed, PlanContext } from "../write/write.ts"
import { drawSecret } from "./commitment.ts"
import { accountsOf, requireSecret } from "./input.ts"
import { approveCall, paymentCalls } from "./payment.ts"
import { type PreparedRegistration, prepareRegistration } from "./prepare.ts"
import { registeredNames } from "./receipts.ts"
import { commitCall, pendingCommitments, registerCall } from "./steps.ts"

const operation = "Registration.register"

/**
 * What the steps of a registration are built from.
 *
 * @internal
 */
export interface RevealInput {
  readonly registration: Pick<
    PreparedRegistration,
    | "names"
    | "owned"
    | "registrar"
    | "owner"
    | "secret"
    | "subregistry"
    | "duration"
    | "token"
    | "referrer"
    | "minCommitmentAge"
    | "maxCommitmentAge"
    | "now"
  >
  /** Approvals the payment still needs. */
  readonly approvals: ReadonlyArray<Plan.Call>
  /** Record calls on the names' resolver, when it is not one ensforge deploys for a name. */
  readonly records: ReadonlyArray<Plan.Call>
  readonly primary: ReverseCalls | undefined
  /** Whether a route sends `register` as another account than the signer. */
  readonly routed: boolean
}

/**
 * The steps of a registration.
 *
 * **Details**
 *
 * - Without a route, the approval rides with the commits, so a batching wallet asks once before the wait (L2). The
 *   reveal waits `MIN_COMMITMENT_AGE + 1` seconds from the commit, or from an earlier commitment's time (D8.5, M3).
 * - Records on the sender's shared resolver go with the reveal, as the ENS app writes them; records on another
 *   resolver are the signer's to write after it.
 * - Through a route, everything after the wait is one execution (H3): the approval for exactly this registration,
 *   the resolver deployments, the registrations, their records, the primary name, and the approval reset to 0.
 *
 * @internal
 */
export const revealSteps = (input: RevealInput): ReadonlyArray<Plan.Step> => {
  const { registration, routed } = input
  const { toCommit, committedAt } = pendingCommitments(registration.names, registration)
  const shared = registration.owned !== undefined
  const seconds = registration.minCommitmentAge + BigInt(1)
  const steps: Array<Plan.Step> = []

  const payNow = routed ? [] : input.approvals
  if (toCommit.length > 0) {
    steps.push({
      id: "commit",
      description: payNow.length > 0 ? "Approve payment and commit" : "Commit to the names",
      calls: [...payNow, ...Arr.map(toCommit, (name) => commitCall(registration.registrar, name))]
    })
  } else if (payNow.length > 0) {
    steps.push({ id: "approve", description: "Approve payment", calls: payNow })
  }

  const reset = routed && input.approvals.length > 0
    ? [approveCall(registration.token, registration.registrar, BigInt(0))]
    : []
  steps.push({
    id: "register",
    description: "Register",
    calls: [
      ...(routed ? input.approvals : []),
      ...(registration.owned?.deploy === undefined ? [] : [registration.owned.deploy]),
      ...Arr.flatMap(registration.names, (name) => [
        ...(name.deploy === undefined ? [] : [name.deploy]),
        registerCall(registration, name)
      ]),
      ...(shared ? input.records : []),
      ...(routed ? input.primary?.calls ?? [] : []),
      ...reset
    ],
    ...(toCommit.length > 0
      ? { waitFor: { seconds } }
      : committedAt === undefined
      ? {}
      : { waitFor: { seconds, since: committedAt } })
  })

  const signer = routed ? { from: "signer" as const } : {}
  if (!shared && input.records.length > 0) {
    steps.push({ id: "records", description: "Set records", calls: input.records, ...signer })
  }
  const primaryCalls = [...(routed ? [] : input.primary?.calls ?? []), ...(input.primary?.signerCalls ?? [])]
  if (primaryCalls.length > 0) {
    steps.push({ id: "primaryName", description: "Set primary name", calls: primaryCalls, ...signer })
  }

  return steps
}

// The secret each plan drew: `value` reads it back, and `Plan` stays plain data.
const secrets = new WeakMap<Plan.Plan, { readonly secret: Hex; readonly commitments: ReadonlyArray<Hex> }>()

/**
 * The plan of `Registration.register`.
 *
 * @internal
 */
export const plan = Effect.fnUntraced(function*(
  options: Registration.RegisterOptions,
  context: PlanContext
): Effect.fn.Return<Plan.Plan, EnsforgeError.EnsforgeError> {
  const reader = { ...context.reader, context: { ...context.reader.context, operation } }
  const { sender, signer } = yield* accountsOf(context, reader.context)
  const secret = options.secret === undefined
    ? yield* drawSecret
    : yield* Effect.fromResult(requireSecret(options.secret, reader.context))
  const registration = yield* prepareRegistration(reader, options, { signer, sender, secret })
  const routed = !isAddressEqual(sender, signer)

  // The registrar charges the price at `register`, which can drift from the quote: the premium decays and the
  // oracle can change. A new approval leaves 2% headroom (KL-22); the balance check stays exact.
  const approvals = yield* paymentCalls(reader, {
    payer: sender,
    token: registration.token,
    spender: registration.registrar,
    amount: registration.total,
    headroom: registration.total / BigInt(50),
    ...(routed ? { funder: signer } : {})
  })
  const explicit = registration.resolver === "new" || registration.resolver === "owned" ? null : registration.resolver
  const resolver = registration.owned?.address ?? explicit ?? undefined
  const { records } = registration
  const recordsOn = resolver === undefined || records === undefined ? [] : yield* Effect.forEach(
    registration.names,
    Effect.fnUntraced(function*(name) {
      // The shared resolver is a PermissionedResolver, keyed by name, even before it is deployed.
      const keying = registration.owned === undefined
        ? (yield* readWriteTarget(reader, resolver, name.node)).keying
        : "name"

      return resolverCall(resolver, yield* recordCalls(name, records, { keying }, reader.context))
    })
  )
  const [first] = registration.names
  const primary = options.primaryName === true && first !== undefined
    ? yield* reverseCalls(reader, { target: signer, signer, sender, scope: "default", name: first.name })
    : undefined

  const plan = makePlan({
    operation,
    chainId: reader.chainId,
    account: signer,
    steps: revealSteps({ registration, approvals, records: recordsOn, primary, routed }),
    requirements: [{
      kind: "balance",
      amount: registration.total,
      token: registration.token,
      ...(routed ? { account: sender } : {})
    }],
    warnings: [
      ...registration.warnings,
      ...pendingCommitments(registration.names, registration).warnings,
      ...(primary?.warnings ?? [])
    ],
    deploys: [
      ...(registration.owned?.deploy === undefined
        ? []
        : [{ contract: "resolver" as const, address: registration.owned.address }]),
      ...Arr.flatMap(
        registration.names,
        (name) => name.deploy === undefined ? [] : [{ contract: "resolver" as const, address: name.resolver }]
      )
    ],
    touches: {
      names: Arr.map(registration.names, (name) => name.name),
      addresses: primary === undefined ? [] : [signer]
    }
  })
  secrets.set(plan, { secret, commitments: Arr.map(registration.names, (name) => name.commitment) })

  return plan
})

/**
 * What `Registration.register` returns once sent: the plan's secret, and the names and price the receipts name.
 *
 * @internal
 */
export const confirmed = (
  { plan: own, reader, receipts }: Confirmed<Registration.register.Output>
): Effect.Effect<Registration.register.Output, EnsforgeError.EnsforgeError> =>
  Effect.map(registeredNames(reader, own, receipts), (registered) => ({
    secret: secrets.get(own)?.secret ?? "0x",
    commitments: secrets.get(own)?.commitments ?? [],
    ...registered
  }))
