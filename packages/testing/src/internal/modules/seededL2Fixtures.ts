import { SetupModule } from "devnet/effect"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"

import { type Facts, type Manifest, select, type Selection } from "../../Fixtures.ts"
import type { Factory } from "../factory.ts"
import { allL2Fixtures } from "../fixtures/all.ts"
import { clockJump } from "../fixtures/Fixture.ts"
import * as L2Context from "../fixtures/L2Context.ts"
import { manifest, runChecks, runPhase } from "../fixtures/stages.ts"
import { sourceInputs } from "../inputs.ts"
import { l2Namespaces } from "./l2Namespaces.ts"

/**
 * The L2 fixtures' states on each L2 chain: the chain's fixtures' `postlaunch` phases, the same 400-day clock jump as
 * Ethereum's, the `afterTime` phases, then every check. The helpers select from the chain's manifest, as `fixtures`'
 * do on Ethereum.
 */
export const l2Fixtures: Factory<
  "l2Fixtures",
  {},
  { readonly manifest: Manifest },
  Selection,
  "l2Namespaces",
  unknown,
  unknown
> = SetupModule.define()({
  name: "l2Fixtures",
  identifier: "ensforge/l2Fixtures",
  version: "1",
  dependsOn: [l2Namespaces.ref],
  inputs: sourceInputs(
    new URL("./seededL2Fixtures.ts", import.meta.url),
    new URL("../fixtures/", import.meta.url),
    new URL("../../Fixtures.ts", import.meta.url),
    new URL("../Artifact.ts", import.meta.url),
    new URL("../../Accounts.ts", import.meta.url),
    new URL("../deployer.ts", import.meta.url),
    new URL("../l2Chains.ts", import.meta.url)
  ),
  setup: Effect.fnUntraced(function*(ctx) {
    const l2 = ctx.modules.l2Namespaces
    const selected = allL2Fixtures.filter((fixture) => fixture.chain === l2.chain)
    const stage = (id: string) => L2Context.make(ctx, id, l2)
    const facts = new Map<string, Facts>()

    yield* runPhase(stage, selected, "postlaunch", facts)
    yield* ctx.clock.advance(Duration.seconds(Number(clockJump)))
    const jumpedAt = yield* ctx.clock.now
    yield* runPhase(stage, selected, "afterTime", facts)
    yield* runChecks(stage, selected, facts)

    const seeded: Manifest = manifest({ profile: l2.chain, jumpedAt, jump: clockJump, fixtures: selected, facts })

    return { manifest: seeded }
  }),
  expose: (_ctx, data: { readonly manifest: Manifest }) => select(data.manifest)
})
