import type { SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"

import type { ensV1 } from "../modules/ensV1/index.ts"
import type { ensV2 } from "../modules/ensV2/index.ts"
import type { l2Families } from "../modules/l2Families.ts"
import type { mocks } from "../modules/mocks.ts"
import { FixtureError, type Profile } from "./Fixture.ts"
import * as Verbs from "./Verbs.ts"

export type { Error, Target } from "./Verbs.ts"

type Outputs = SetupModule.Outputs<[typeof ensV1.ref, typeof ensV2.ref, typeof mocks.ref, typeof l2Families.ref]>

/**
 * The ENSv1 contracts, as the `ensV1` module left them.
 *
 * @internal
 */
export type V1 = Outputs["ensV1"]

/**
 * The ENSv2 contracts, as the `ensV2` module left them.
 *
 * @internal
 */
export type V2 = Outputs["ensV2"]

/**
 * The L2 families' Ethereum resolvers, as the `l2Families` module left them.
 *
 * @internal
 */
export type Families = Outputs["l2Families"]

/**
 * What an Ethereum fixture's phases work with: the verbs and the devnet's ENS contracts.
 *
 * @internal
 */
export interface Context extends Verbs.Verbs {
  readonly profile: Profile
  readonly v1: V1
  readonly mocks: Outputs["mocks"]
  /** The ENSv2 contracts; fails on a devnet without them. */
  readonly v2: Effect.Effect<V2, FixtureError>
  /** The L2 families' Ethereum resolvers; fails on a devnet without them. */
  readonly families: Effect.Effect<Families, FixtureError>
}

/**
 * The contracts an Ethereum fixture stage runs with.
 *
 * @internal
 */
export interface Contracts {
  readonly profile: Profile
  readonly v1: V1
  readonly mocks: Outputs["mocks"]
  readonly v2: V2 | undefined
  readonly families: Families | undefined
}

/**
 * The context of Ethereum fixture `id`'s phases.
 *
 * @internal
 */
export const make = (ctx: SetupModule.Context<unknown>, id: string, contracts: Contracts): Context => {
  const needs = <A>(value: A | undefined, what: string): Effect.Effect<A, FixtureError> =>
    value === undefined
      ? Effect.fail(new FixtureError({ fixture: id, message: `needs ${what}, which ${contracts.profile} lacks` }))
      : Effect.succeed(value)

  return {
    ...Verbs.make(ctx, { id }),
    profile: contracts.profile,
    v1: contracts.v1,
    mocks: contracts.mocks,
    v2: needs(contracts.v2, "ENSv2"),
    families: needs(contracts.families, "the L2 families' resolvers")
  }
}
