import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import type { Facts, Profile as ProfileType, Tags } from "../../Fixtures.ts"
import type { L2Chain } from "../l2Chains.ts"
import type * as Context from "./Context.ts"
import type { L2Context } from "./L2Context.ts"
import type * as Verbs from "./Verbs.ts"

/**
 * The devnet declarations fixtures are seeded on.
 */
export const Profile = Schema.Literals(["mainnet", "sepolia", "v1Live"])

export type Profile = ProfileType

type Phase<C> = (context: C, facts: Facts) => Effect.Effect<Facts, Verbs.Error>

/**
 * One seeded name state, whose phases run with context `C`. Phases run in build order: `prelaunch` before the ENSv2
 * launch (ENSv1 history), `postlaunch` after it, `afterTime` after the build's single clock jump (`clockJump`), and
 * `check` last, against the final state. Each phase returns facts that are merged into the fixture's manifest entry.
 */
export interface FixtureOf<C> {
  readonly id: string
  /** Catalog IDs (`test/fixtures/catalog/*.json`) this state serves. */
  readonly cases: ReadonlyArray<string>
  readonly tags: Tags
  readonly prelaunch?: Phase<C>
  readonly postlaunch?: Phase<C>
  readonly afterTime?: Phase<C>
  readonly check: (context: C, facts: Facts) => Effect.Effect<void, Verbs.Error>
}

/**
 * A name state on Ethereum.
 */
export interface Fixture extends FixtureOf<Context.Context> {
  /** Needs ENSv2, so it is not seeded on `v1Live`. */
  readonly v2?: true
  /** Needs the ENSv2 launch, so it is not seeded on `v1Live`. */
  readonly launched?: true
  /** Needs ENSv1's controllers after the clock jump, so it is seeded on `v1Live` only. */
  readonly unlaunched?: true
  /** Also seeded on `sepolia`, whose capabilities change this state. */
  readonly sepolia?: true
  /** Left out of the premigration: ENSv2 holds no reservation for the name's `.eth` second-level name. */
  readonly unreserved?: true
  /** Needs the L2 families' Ethereum resolvers, so it is seeded on `mainnet` only. */
  readonly namespaces?: true
}

/**
 * A name state on an L2 chain. L2s have no launch, so the first phase is `postlaunch`.
 */
export interface L2Fixture extends Omit<FixtureOf<L2Context>, "prelaunch"> {
  readonly chain: L2Chain
}

/**
 * The seconds the build clock jumps once, after every fixture is registered.
 */
export const clockJump = BigInt("400") * BigInt("86400")

/**
 * Whether `fixture` is seeded on `profile`.
 */
export const seededOn = (fixture: Fixture, profile: Profile): boolean => {
  switch (profile) {
    case "v1Live":
      return fixture.v2 !== true && fixture.launched !== true && fixture.namespaces !== true
    case "sepolia":
      return fixture.sepolia === true && fixture.unlaunched !== true && fixture.namespaces !== true
    case "mainnet":
      return fixture.unlaunched !== true
  }
}
