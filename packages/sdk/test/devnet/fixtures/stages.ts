import type { SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"
import { namehash } from "viem"

import * as FixtureContext from "./Context.ts"
import { type Facts, type Fixture, FixtureError, type Manifest, type Profile } from "./Fixture.ts"

/**
 * The chain a fixture stage runs on: its setup context and the ENS contracts there.
 *
 * @internal
 */
export interface Stage {
  readonly ctx: SetupModule.Context<unknown>
  readonly profile: Profile
  readonly v1: FixtureContext.V1
  readonly mocks: FixtureContext.Context["mocks"]
  readonly v2: FixtureContext.V2 | undefined
}

const run = <A>(
  stage: Stage,
  fixture: Fixture,
  label: string,
  f: (context: FixtureContext.Context) => Effect.Effect<A, FixtureContext.Error>
): Effect.Effect<A, FixtureError> =>
  f(FixtureContext.make(stage.ctx, { ...stage, id: fixture.id })).pipe(
    Effect.mapError((cause) =>
      cause._tag === "FixtureError"
        ? cause
        : new FixtureError({ fixture: fixture.id, message: `${label}: ${cause.message}`, cause })
    )
  )

/**
 * Runs `phase` of every fixture that has one, in order, merging the facts each returns into `facts`.
 *
 * @internal
 */
export const runPhase = Effect.fnUntraced(function*(
  stage: Stage,
  fixtures: ReadonlyArray<Fixture>,
  phase: "prelaunch" | "postlaunch" | "afterTime",
  facts: Map<string, Facts>
) {
  for (const fixture of fixtures) {
    const f = fixture[phase]
    if (f === undefined) continue

    const found = yield* run(stage, fixture, phase, (context) => f(context, facts.get(fixture.id) ?? {}))
    facts.set(fixture.id, { ...facts.get(fixture.id), ...found })
  }
})

/**
 * Runs every fixture's `check` against the final state, so a fixture that did not seed what it claims fails the
 * build.
 *
 * @internal
 */
export const runChecks = Effect.fnUntraced(function*(
  stage: Stage,
  fixtures: ReadonlyArray<Fixture>,
  facts: Map<string, Facts>
) {
  for (const fixture of fixtures) {
    yield* run(stage, fixture, "check", (context) => fixture.check(context, facts.get(fixture.id) ?? {}))
  }
})

/**
 * The manifest of a build that seeded `fixtures`.
 *
 * @internal
 */
export const manifest = (params: {
  readonly profile: Profile
  readonly jumpedAt: bigint
  readonly jump: bigint
  readonly fixtures: ReadonlyArray<Fixture>
  readonly facts: Map<string, Facts>
}): Manifest => ({
  profile: params.profile,
  clock: { jumpedAt: params.jumpedAt, jump: params.jump },
  fixtures: params.fixtures.map((fixture) => {
    const facts = params.facts.get(fixture.id) ?? {}
    const name = String(facts["name"])

    return { id: fixture.id, name, node: namehash(name), tags: fixture.tags, cases: fixture.cases, facts }
  })
})
