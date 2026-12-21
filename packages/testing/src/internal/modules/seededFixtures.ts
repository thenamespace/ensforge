import { type DevnetError, SetupModule } from "devnet/effect"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import { type Facts, type FixtureError, type Manifest, select, type Selection } from "../../Fixtures.ts"
import type { Factory } from "../factory.ts"
import { allFixtures } from "../fixtures/all.ts"
import * as FixtureContext from "../fixtures/Context.ts"
import { clockJump, Profile, seededOn } from "../fixtures/Fixture.ts"
import { manifest, runChecks, runPhase } from "../fixtures/stages.ts"
import { sourceInputs } from "../inputs.ts"
import { cutover } from "./cutover.ts"
import { ensV1 } from "./ensV1/module.ts"
import { ensV2 } from "./ensV2/module.ts"
import { l2Families } from "./l2Families.ts"
import { mocks } from "./mocks.ts"
import { premigration } from "./premigration.ts"

/**
 * The fixtures' states after the launch: every fixture's `postlaunch` phase, one clock jump of 400 days, the
 * `afterTime` phases, then every fixture's `check`, so a bad seed fails the build. The data is the manifest, and the
 * helpers select from it: `byId`, `forCase`, `where` and `one`.
 */
export const fixtures: Factory<
  "fixtures",
  { readonly profile: Profile },
  { readonly manifest: Manifest },
  Selection,
  "ensV1" | "mocks" | "premigration",
  DevnetError.DevnetError | FixtureError
> = SetupModule.define()({
  name: "fixtures",
  identifier: "ensforge/fixtures",
  version: "1",
  options: Schema.Struct({ profile: Profile }),
  dependsOn: [
    ensV1.ref,
    mocks.ref,
    premigration.ref,
    SetupModule.optional(ensV2.ref),
    // Only so the launch runs first where there is one.
    SetupModule.optional(cutover.ref),
    SetupModule.optional(l2Families.ref)
  ],
  inputs: sourceInputs(
    new URL("./seededFixtures.ts", import.meta.url),
    new URL("../fixtures/", import.meta.url),
    new URL("../../Fixtures.ts", import.meta.url),
    new URL("../Artifact.ts", import.meta.url),
    new URL("../../Accounts.ts", import.meta.url),
    new URL("../deployer.ts", import.meta.url),
    new URL("../l2Chains.ts", import.meta.url)
  ),
  setup: Effect.fnUntraced(function*(ctx, { profile }) {
    const { ensV1: v1, ensV2: v2, mocks, l2Families: families } = ctx.modules
    const contracts = { profile, v1, mocks, v2, families }
    const stage = (id: string) => FixtureContext.make(ctx, id, contracts)
    const selected = allFixtures.filter((fixture) => seededOn(fixture, profile))
    const facts = new Map<string, Facts>(Object.entries(ctx.modules.premigration.facts))

    yield* runPhase(stage, selected, "postlaunch", facts)
    yield* ctx.clock.advance(Duration.seconds(Number(clockJump)))
    const jumpedAt = yield* ctx.clock.now
    yield* runPhase(stage, selected, "afterTime", facts)
    yield* runChecks(stage, selected, facts)

    const seeded: Manifest = manifest({ profile, jumpedAt, jump: clockJump, fixtures: selected, facts })

    return { manifest: seeded }
  }),
  expose: (_ctx, data: { readonly manifest: Manifest }) => select(data.manifest)
})
