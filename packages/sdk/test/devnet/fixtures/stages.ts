import * as Effect from "effect/Effect"
import { namehash } from "viem"

import type { L2Chain } from "../modules/l2Namespaces.ts"
import { type Facts, FixtureError, type FixtureOf, type Manifest, type Profile } from "./Fixture.ts"
import type * as Verbs from "./Verbs.ts"

const run = <C, A>(
  context: (id: string) => C,
  fixture: FixtureOf<C>,
  label: string,
  f: (context: C) => Effect.Effect<A, Verbs.Error>
): Effect.Effect<A, FixtureError> =>
  f(context(fixture.id)).pipe(
    Effect.mapError((cause) =>
      cause._tag === "FixtureError"
        ? cause
        : new FixtureError({ fixture: fixture.id, message: `${label}: ${cause.message}`, cause })
    )
  )

/**
 * Runs `phase` of every fixture that has one, in order, merging the facts each returns into `facts`. `context` makes
 * each fixture's context from its ID.
 *
 * @internal
 */
export const runPhase = Effect.fnUntraced(function*<C>(
  context: (id: string) => C,
  fixtures: ReadonlyArray<FixtureOf<C>>,
  phase: "prelaunch" | "postlaunch" | "afterTime",
  facts: Map<string, Facts>
) {
  for (const fixture of fixtures) {
    const f = fixture[phase]
    if (f === undefined) continue

    const found = yield* run(context, fixture, phase, (c) => f(c, facts.get(fixture.id) ?? {}))
    facts.set(fixture.id, { ...facts.get(fixture.id), ...found })
  }
})

/**
 * Runs every fixture's `check` against the final state, so a fixture that did not seed what it claims fails the
 * build.
 *
 * @internal
 */
export const runChecks = Effect.fnUntraced(function*<C>(
  context: (id: string) => C,
  fixtures: ReadonlyArray<FixtureOf<C>>,
  facts: Map<string, Facts>
) {
  for (const fixture of fixtures) {
    yield* run(context, fixture, "check", (c) => fixture.check(c, facts.get(fixture.id) ?? {}))
  }
})

/**
 * The manifest of a build that seeded `fixtures`.
 *
 * @internal
 */
export const manifest = <C>(params: {
  readonly profile: Profile | L2Chain
  readonly jumpedAt: bigint
  readonly jump: bigint
  readonly fixtures: ReadonlyArray<FixtureOf<C>>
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
