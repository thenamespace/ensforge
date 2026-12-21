import type { Write as Writes } from "@ensforge/sdk"
import { EnsforgeError, Write } from "@ensforge/sdk/effect"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

import { passingWaits } from "../../chain/registration/registration.test-utils.ts"
import type { Model } from "./model.ts"
import type { ActorName, World } from "./world.ts"

/**
 * A step that broke the model's prediction or an invariant.
 *
 * @internal
 */
export class SequenceFailure extends Data.TaggedError("SequenceFailure")<{ readonly message: string }> {}

/**
 * A small non-negative index: commands pick entities and actors modulo what exists.
 *
 * @internal
 */
export const Index = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 5 }))

/**
 * What the model predicts for a write: success, a refusal with one of `codes`, or, where the model does not decide,
 * either. `"*"` stands for any typed refusal.
 *
 * @internal
 */
export type Expectation =
  | { readonly ok: true }
  | { readonly refused: ReadonlyArray<string> }
  | { readonly either: ReadonlyArray<string> }

/**
 * @internal
 */
export const succeeds: Expectation = { ok: true }

/**
 * @internal
 */
export const refused = (...codes: ReadonlyArray<string>): Expectation => ({ refused: codes })

/**
 * @internal
 */
export const either = (...codes: ReadonlyArray<string>): Expectation => ({ either: codes })

/**
 * Any typed refusal; for writes whose outcome the contracts decide.
 *
 * @internal
 */
export const anyCode = "*"

/**
 * The outcome of a write: its result, or the code of the typed ensforge error it failed with.
 *
 * @internal
 */
export type Outcome =
  | { readonly ok: true; readonly result: Writes.Write.Result<unknown> }
  | { readonly ok: false; readonly code: string }

/**
 * A run's tally: how often each write succeeded or failed with each code, to show what it exercised.
 *
 * @internal
 */
export type Tally = Map<string, number>

const json = (value: unknown) => JSON.stringify(value, (_, item) => typeof item === "bigint" ? String(item) : item)

/**
 * Sends `write` as `actor` and checks the outcome against `expected`. Every failure must be a typed ensforge error.
 * The devnet's clock moves past every wait the send reports, such as a commitment's minimum age.
 *
 * @internal
 */
export const send = Effect.fnUntraced(function*(options: {
  readonly world: World
  readonly tally: Tally
  readonly actor: ActorName
  readonly label: string
  readonly write: Writes.Write.Any
  readonly expected: Expectation
}) {
  const { actor, expected, label, tally, world, write } = options
  const description = `${actor} ${label}`

  const exit = yield* Effect.exit(
    passingWaits((onStep) => Write.send(write, { onStep }), Mainnet).pipe(Effect.provideContext(world.as[actor]))
  )
  const outcome: Outcome | { readonly untyped: string } = Exit.isSuccess(exit)
    ? { ok: true, result: exit.value }
    : Result.match(Exit.findError(exit), {
      onSuccess: (error) =>
        EnsforgeError.isEnsforgeError(error) ? { ok: false, code: error.code } : { untyped: String(error) },
      onFailure: () => ({ untyped: Cause.pretty(exit.cause) })
    })

  const key = `${label.slice(0, label.indexOf("("))} ${
    "untyped" in outcome ? "untyped" : outcome.ok ? "ok" : outcome.code
  }`
  tally.set(key, (tally.get(key) ?? 0) + 1)

  if ("untyped" in outcome) {
    return yield* new SequenceFailure({ message: `${description} failed with an untyped error: ${outcome.untyped}` })
  }
  if ("ok" in expected && !outcome.ok) {
    return yield* new SequenceFailure({ message: `${description} was refused: ${outcome.code}` })
  }
  if ("refused" in expected && outcome.ok) {
    return yield* new SequenceFailure({ message: `${description} succeeded; expected ${expected.refused.join(" | ")}` })
  }
  const allowed = "refused" in expected ? expected.refused : "either" in expected ? expected.either : []
  if (!outcome.ok && !allowed.includes(outcome.code) && !allowed.includes(anyCode)) {
    return yield* new SequenceFailure({
      message: `${description} failed ${outcome.code}; expected ${allowed.join(" | ") || "success"}`
    })
  }

  return outcome
})

/**
 * Formats a command's options for a failure message.
 *
 * @internal
 */
export const describe = (operation: string, options: unknown): string => `${operation}(${json(options)})`

/**
 * What a command runs with.
 *
 * @internal
 */
export interface Run {
  readonly world: World
  readonly tally: Tally
  readonly model: Model
}

// A write is checked against the latest block but mined in a later one, and a registration waits a minute for its
// commitment: a sequence may move this far between a prediction and the block that decides it.
const drift = 120n

/**
 * `predict` at the model's time and `drift` seconds later. When a boundary falls in between, the write may go either
 * way, and fail with whatever the contracts raise on the other side of it.
 *
 * @internal
 */
export const stable = (model: Model, predict: (model: Model) => Expectation): Expectation => {
  const now = predict(model)
  const later = predict({ ...model, now: model.now + drift })

  return json(now) === json(later) ? now : either(anyCode)
}

/**
 * Whether any name's expiry, grace end or reservation end falls within `drift` of the model's time: a check made now
 * and a simulation of the next block may then rightly disagree.
 *
 * @internal
 */
export const nearBoundary = (model: Model, world: World): boolean => {
  const v1 = Object.values(model.v1).flatMap((entry) => [
    entry.expiry,
    entry.expiry + world.constants.v1GracePeriod,
    entry.reservation
  ])
  const v2 = Object.values(model.v2).flatMap((entry) =>
    entry === undefined ? [] : [entry.expiry, entry.expiry + world.constants.gracePeriod]
  )

  return [...v1, ...v2].some((boundary) => boundary + drift >= model.now && boundary <= model.now + drift)
}
