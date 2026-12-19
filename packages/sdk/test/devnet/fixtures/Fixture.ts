import * as Arr from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { type Address, getAddress, type Hex } from "viem"

import type { L2Chain } from "../modules/l2Namespaces.ts"
import type * as Context from "./Context.ts"
import type { L2Context } from "./L2Context.ts"
import type * as Verbs from "./Verbs.ts"

/**
 * The devnet declarations fixtures are seeded on.
 *
 * @internal
 */
export const Profile = Schema.Literals(["mainnet", "sepolia", "v1Live"])

/**
 * @internal
 */
export type Profile = typeof Profile.Type

/**
 * What a fixture records about the state it seeded: addresses, expiries and expected values. `name` is always among
 * them.
 *
 * @internal
 */
export type Facts = { readonly [key: string]: string | number | boolean | bigint | null }

/**
 * The address fact `key`, which a fixture's earlier phase recorded.
 *
 * @internal
 */
export const factAddress = (facts: Facts, key: string): Address => getAddress(String(facts[key]))

/**
 * Axis to value, such as `{ kind: "v1-wrapped", fuses: "locked" }`. Tests select fixtures by these.
 *
 * @internal
 */
export type Tags = { readonly [axis: string]: string }

/**
 * A seeded fixture failed its own check, or was asked for something its devnet does not have.
 *
 * @internal
 */
export class FixtureError extends Data.TaggedError("FixtureError")<{
  readonly fixture: string
  readonly message: string
  readonly cause?: unknown
}> {}

type Phase<C> = (context: C, facts: Facts) => Effect.Effect<Facts, Verbs.Error>

/**
 * One seeded name state, whose phases run with context `C`. Phases run in build order: `prelaunch` before the ENSv2
 * launch (ENSv1 history), `postlaunch` after it, `afterTime` after the build's single clock jump (`clockJump`), and
 * `check` last, against the final state. Each phase returns facts that are merged into the fixture's manifest entry.
 *
 * @internal
 */
export interface FixtureOf<C> {
  readonly id: string
  /** Catalog IDs (`test/fixtures/catalog/cases.json`) this state serves. */
  readonly cases: ReadonlyArray<string>
  readonly tags: Tags
  readonly prelaunch?: Phase<C>
  readonly postlaunch?: Phase<C>
  readonly afterTime?: Phase<C>
  readonly check: (context: C, facts: Facts) => Effect.Effect<void, Verbs.Error>
}

/**
 * A name state on Ethereum.
 *
 * @internal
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
 *
 * @internal
 */
export interface L2Fixture extends Omit<FixtureOf<L2Context>, "prelaunch"> {
  readonly chain: L2Chain
}

/**
 * A seeded fixture as tests see it.
 *
 * @internal
 */
export interface Entry {
  readonly id: string
  readonly name: string
  readonly node: Hex
  readonly tags: Tags
  readonly cases: ReadonlyArray<string>
  readonly facts: Facts
}

/**
 * What a profile's build seeded.
 *
 * @internal
 */
export interface Manifest {
  /** The profile of an Ethereum build, or the L2 chain. */
  readonly profile: Profile | L2Chain
  /** The timestamp of the build's clock jump, and its length in seconds. */
  readonly clock: { readonly jumpedAt: bigint; readonly jump: bigint }
  readonly fixtures: ReadonlyArray<Entry>
}

/**
 * The seconds the build clock jumps once, after every fixture is registered.
 *
 * @internal
 */
export const clockJump = 400n * 86_400n

/**
 * Whether `fixture` is seeded on `profile`.
 *
 * @internal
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

/**
 * Selection over a seeded build's manifest: by ID, by catalog case, or by tags.
 *
 * @internal
 */
export const select = (manifest: Manifest) => {
  const where = (tags: Tags): ReadonlyArray<Entry> =>
    Arr.filter(manifest.fixtures, (entry) => Object.entries(tags).every(([axis, value]) => entry.tags[axis] === value))

  return {
    byId: (id: string): Effect.Effect<Entry, FixtureError> =>
      Effect.fromNullishOr(manifest.fixtures.find((entry) => entry.id === id)).pipe(
        Effect.mapError(() => new FixtureError({ fixture: id, message: `is not seeded on ${manifest.profile}` }))
      ),
    /** The fixtures that serve catalog case `id` (`O08`, `M:A3`). */
    forCase: (id: string): ReadonlyArray<Entry> => Arr.filter(manifest.fixtures, (entry) => entry.cases.includes(id)),
    where,
    /** The one fixture matching `tags`; fails when none or several match. */
    one: (tags: Tags): Effect.Effect<Entry, FixtureError> => {
      const found = where(tags)
      const [only] = found

      return found.length === 1 && only !== undefined
        ? Effect.succeed(only)
        : Effect.fail(
          new FixtureError({
            fixture: JSON.stringify(tags),
            message: `${found.length} fixtures match on ${manifest.profile}`
          })
        )
    }
  }
}
