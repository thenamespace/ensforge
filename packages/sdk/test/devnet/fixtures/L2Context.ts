import type { SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"

import type { L2Chain, l2Namespaces } from "../modules/l2Namespaces.ts"
import { FixtureError } from "./Fixture.ts"
import * as Verbs from "./Verbs.ts"

/**
 * An L2 chain's ENS contracts, as the `l2Namespaces` module left them. A family the chain does not run is `null`.
 *
 * @internal
 */
export type L2 = SetupModule.Outputs<[typeof l2Namespaces.ref]>["l2Namespaces"]

/**
 * The families an L2 chain may run.
 *
 * @internal
 */
export type Family = "basenames" | "durin" | "namespace" | "linea" | "celonames"

/**
 * What an L2 fixture's phases work with: the verbs and the chain's ENS contracts.
 *
 * @internal
 */
export interface L2Context extends Verbs.Verbs {
  readonly chain: L2Chain
  readonly l2: L2
  /** The contracts of `family`; fails on a chain that does not run it. */
  readonly family: <F extends Family>(family: F) => Effect.Effect<NonNullable<L2[F]>, FixtureError>
}

/**
 * The context of L2 fixture `id`'s phases on the chain `l2` describes.
 *
 * @internal
 */
export const make = (ctx: SetupModule.Context<unknown>, id: string, l2: L2): L2Context => ({
  ...Verbs.make(ctx, { id }),
  chain: l2.chain,
  l2,
  family: (family) =>
    Effect.fromNullishOr(l2[family]).pipe(
      Effect.mapError(() => new FixtureError({ fixture: id, message: `needs ${family}, which ${l2.chain} lacks` }))
    )
})
