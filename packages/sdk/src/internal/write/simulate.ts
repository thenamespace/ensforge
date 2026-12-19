import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { Address, Hex } from "viem"
import { call, estimateGas, getBlock, simulateBlocks, simulateCalls } from "viem/actions"

import * as ChainError from "../../ChainError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import { fromViem } from "../errors/fromViem.ts"
import { fromRevert } from "../errors/revert.ts"

/**
 * Where simulation runs: the chain's read client and the account the calls run as.
 *
 * @internal
 */
export interface Target {
  readonly client: Ensforge.ViemClient
  readonly chainId: number
  readonly account: Address | undefined
  readonly operation: string
}

interface Outcome {
  readonly error: EnsforgeError.EnsforgeError | undefined
  readonly gas: bigint | undefined
}

const contextOf = (target: Target, contract?: Address) => ({
  operation: target.operation,
  chainId: target.chainId,
  account: target.account,
  contract
})

const tryRpc = <A>(target: Target, f: () => Promise<A>, contract?: Address) =>
  Effect.tryPromise({ try: f, catch: (error) => fromViem(error, contextOf(target, contract)) })

/**
 * Steps that run against current state: those before the first wait. Later steps need time to pass after earlier
 * ones are mined (register after commit), so they are simulated again right before they are sent.
 *
 * @internal
 */
export const simulatableSteps = (plan: Plan.Plan): ReadonlyArray<Plan.Step> => {
  const firstWait = plan.steps.findIndex((step) => step.waitFor !== undefined)

  return firstWait === -1 ? plan.steps : plan.steps.slice(0, firstWait)
}

// A failed call is a revert. Its data decodes against every ENS error; without data viem would call it "zero data",
// which reads as a missing contract.
const outcomeOf = (
  result: {
    readonly status: "success" | "failure"
    readonly data: Hex
    readonly gasUsed: bigint
    readonly error?: unknown
  },
  target: Target,
  to: Address
): Outcome => ({
  gas: result.gasUsed,
  error: result.status === "success" ? undefined : result.data === "0x"
    ? new ChainError.ChainError({
      reason: new ChainError.ContractReverted({ data: "0x", cause: result.error }),
      ...contextOf(target, to)
    })
    : fromRevert({ data: result.data }, { contract: to, cause: result.error }, contextOf(target, to))
})

// `eth_simulateV1` runs the calls in order, each seeing the state the previous ones leave (an approval before a
// payment, a resolver change before records).
const simulateSequence = (target: Target, calls: ReadonlyArray<Plan.Call>) =>
  tryRpc(target, () =>
    simulateCalls(target.client, {
      ...(target.account === undefined ? {} : { account: target.account }),
      calls: calls.map(({ to, data, value }) => ({ to, data, value }))
    })).pipe(
      Effect.map(({ results }) => results.map((result, index) => outcomeOf(result, target, calls[index]?.to ?? "0x")))
    )

// RPCs without `eth_simulateV1`: each call alone against current state.
const simulateEach = (target: Target, calls: ReadonlyArray<Plan.Call>) =>
  Effect.forEach(
    calls,
    ({ to, data, value }) =>
      tryRpc(
        target,
        () =>
          call(target.client, {
            to,
            data,
            value,
            ...(target.account === undefined ? {} : { account: target.account })
          }),
        to
      )
        .pipe(
          Effect.match({
            onFailure: (error): Outcome => ({ error, gas: undefined }),
            onSuccess: (): Outcome => ({ error: undefined, gas: undefined })
          })
        )
  )

const simulateInOrder = (target: Target, calls: ReadonlyArray<Plan.Call>) =>
  simulateSequence(target, calls).pipe(Effect.catch(() => simulateEach(target, calls)))

// Every step in `eth_simulateV1` blocks, a new block at each wait, timed that long after the one before, so a
// registration is simulated after its commitment has aged. `None` when the node ignores the block times asked for:
// a step after a wait would then fail only because no time passed.
const simulateAcrossWaits = Effect.fnUntraced(function*(target: Target, steps: ReadonlyArray<Plan.Step>) {
  const segments: Array<Array<Plan.Step>> = []
  for (const step of steps) {
    const last = segments.at(-1)
    if (last === undefined || step.waitFor !== undefined) segments.push([step])
    else last.push(step)
  }

  const latest = yield* tryRpc(target, () => getBlock(target.client))
  const one = BigInt(1)
  let time = latest.timestamp
  const blocks = segments.map((segment, index) => {
    const wait = segment[0]?.waitFor
    const after = wait?.since === undefined ? time + one + (wait?.seconds ?? BigInt(0)) : wait.since + wait.seconds
    time = after > time ? after : time + one
    const calls = Arr.flatMap(segment, (step) => step.calls)

    return {
      calls,
      time,
      request: {
        blockOverrides: { number: latest.number + BigInt(index) + one, time },
        calls: calls.map(({ to, data, value }) => ({
          ...(target.account === undefined ? {} : { account: target.account }),
          to,
          data,
          value
        }))
      }
    }
  })

  const simulated = yield* tryRpc(
    target,
    () => simulateBlocks(target.client, { blocks: blocks.map((block) => block.request) })
  )
  if (!blocks.every((block, index) => simulated[index]?.timestamp === block.time)) return Option.none()

  return Option.some(Arr.flatMap(blocks, (block, index) =>
    block.calls.map((call, position): Outcome => {
      const result = simulated[index]?.calls[position]

      return result === undefined ? { error: undefined, gas: undefined } : outcomeOf(result, target, call.to)
    })))
})

const stepResults = (steps: ReadonlyArray<Plan.Step>, outcomes: ReadonlyArray<Outcome>): Plan.Simulation["steps"] => {
  let offset = 0

  return steps.map((step) => {
    const error = outcomes.slice(offset, offset + step.calls.length).find((outcome) => outcome.error !== undefined)
      ?.error
    offset += step.calls.length

    return error === undefined ? { id: step.id, ok: true } : { id: step.id, ok: false, error }
  })
}

/**
 * Simulates one step against current state, its calls in order: its error, when it would fail.
 *
 * @internal
 */
export const simulateStep = (target: Target, step: Plan.Step): Effect.Effect<EnsforgeError.EnsforgeError | undefined> =>
  simulateInOrder(target, step.calls).pipe(
    Effect.map((outcomes) => outcomes.find((outcome) => outcome.error !== undefined)?.error)
  )

/**
 * Simulates the plan's steps in order, each seeing the effects of the ones before. Nodes that cannot time simulated
 * blocks see only the steps before the first wait.
 *
 * @internal
 */
export const simulatePlan = Effect.fnUntraced(function*(target: Target, plan: Plan.Plan) {
  const before = simulatableSteps(plan)
  const across = before.length < plan.steps.length
    ? yield* simulateAcrossWaits(target, plan.steps).pipe(Effect.orElseSucceed(Option.none))
    : Option.none()
  const steps = Option.isSome(across) ? plan.steps : before
  const outcomes = Option.isSome(across)
    ? across.value
    : yield* simulateInOrder(target, Arr.flatMap(steps, (step) => step.calls))
  const results = stepResults(steps, outcomes)

  return { ok: results.every((step) => step.ok), plan, steps: results } satisfies Plan.Simulation
})

/**
 * The gas limit a call is sent with: its estimate and a fifth more. Wallets often send exactly their estimate, some
 * costs change by the second (an ENSv2 premium decays), and a simulation reports the gas a call used, not the limit
 * it needs.
 *
 * @internal
 */
export const withHeadroom = (estimate: bigint): bigint => estimate * BigInt(6) / BigInt(5)

/**
 * The gas and value of the plan's simulatable calls. Gas comes from the in-order simulation when the RPC supports
 * it, so calls that depend on earlier ones estimate right.
 *
 * @internal
 */
export const estimatePlan = Effect.fnUntraced(function*(
  target: Target,
  plan: Plan.Plan
): Effect.fn.Return<Plan.Estimate, EnsforgeError.EnsforgeError> {
  const calls = Arr.flatMap(simulatableSteps(plan), (step) => step.calls)
  const simulated = yield* simulateSequence(target, calls).pipe(
    Effect.map((outcomes) => outcomes.every((outcome) => outcome.gas !== undefined) ? outcomes : undefined),
    Effect.orElseSucceed(() => undefined)
  )
  const failed = simulated?.find((outcome) => outcome.error !== undefined)?.error
  if (failed !== undefined) return yield* Effect.fail(failed)

  const gas = simulated?.map((outcome) => outcome.gas ?? BigInt(0)) ??
    (yield* Effect.forEach(
      calls,
      ({ to, data, value }) =>
        tryRpc(target, () =>
          estimateGas(target.client, {
            to,
            data,
            value,
            ...(target.account === undefined ? {} : { account: target.account })
          }), to)
    ))

  return {
    plan,
    gas: gas.reduce((total, used) => total + withHeadroom(used), BigInt(0)),
    value: plan.calls.reduce((total, { value }) => total + value, BigInt(0))
  }
})
