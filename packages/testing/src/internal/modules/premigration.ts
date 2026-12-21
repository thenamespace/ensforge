import { DevnetError, SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { encodeFunctionData, zeroAddress } from "viem"

import type { Facts, FixtureError } from "../../Fixtures.ts"
import { moduleDeployer } from "../deployer.ts"
import type { Factory } from "../factory.ts"
import { allFixtures } from "../fixtures/all.ts"
import { labelId } from "../fixtures/builders/names.ts"
import * as FixtureContext from "../fixtures/Context.ts"
import { days } from "../fixtures/durations.ts"
import { Profile, seededOn } from "../fixtures/Fixture.ts"
import { runPhase } from "../fixtures/stages.ts"
import { sourceInputs } from "../inputs.ts"
import { ensV1 } from "./ensV1/module.ts"
import { ensV2 } from "./ensV2/module.ts"
import { mocks } from "./mocks.ts"

/**
 * ENS history before the ENSv2 launch: every fixture's `prelaunch` phase, then, where ENSv2 is deployed, the
 * premigration. Before the launch, ENSv2 reserved every ENSv1 `.eth` label that was registered or in grace, until
 * its ENSv1 expiry plus the migration bonus; mainnet and Sepolia both did. Here that is the fixtures' second-level
 * names and those their subnames sit under, except fixtures marked `unreserved`. Premigrated fixtures record
 * `premigrated: true`, and fixtures below one `belowPremigrated: true`.
 */
export const premigration: Factory<
  "premigration",
  { readonly profile: Profile },
  { facts: { [k: string]: Facts } },
  {},
  "ensV1" | "mocks",
  DevnetError.DevnetError | FixtureError | DevnetError.ViemFailed
> = SetupModule.define()({
  name: "premigration",
  identifier: "ensforge/premigration",
  version: "1",
  options: Schema.Struct({ profile: Profile }),
  dependsOn: [ensV1.ref, mocks.ref, SetupModule.optional(ensV2.ref)],
  inputs: sourceInputs(
    new URL("./premigration.ts", import.meta.url),
    new URL("../fixtures/", import.meta.url),
    new URL("../../Fixtures.ts", import.meta.url),
    new URL("../Artifact.ts", import.meta.url),
    new URL("../../Accounts.ts", import.meta.url),
    new URL("../deployer.ts", import.meta.url)
  ),
  setup: Effect.fnUntraced(function*(ctx, { profile }) {
    const { ensV1: v1, ensV2: v2, mocks } = ctx.modules
    const selected = allFixtures.filter((fixture) => seededOn(fixture, profile))
    const facts = new Map<string, Facts>()

    // The families' resolvers come after the launch, so no prelaunch phase sees them.
    const contracts = { profile, v1, mocks, v2, families: undefined }
    yield* runPhase((id) => FixtureContext.make(ctx, id, contracts), selected, "prelaunch", facts)
    if (v2 === undefined) return { facts: Object.fromEntries(facts) }

    // The `.eth` second-level name each fixture is or sits under.
    const secondLevel = (id: string) => /[^.]+\.eth$/u.exec(String(facts.get(id)?.["name"]))?.[0]
    const excluded = new Set(selected.filter((fixture) => fixture.unreserved === true).map(({ id }) => secondLevel(id)))
    const names = new Set(selected.map(({ id }) => secondLevel(id)).filter((name) => name !== undefined))
    const now = yield* ctx.clock.now
    const read = <A>(description: string, f: () => Promise<A>) =>
      Effect.tryPromise({
        try: f,
        catch: (cause) => new DevnetError.ViemFailed({ errorName: "ReadFailed", description, cause })
      })

    const reservations: Array<{ readonly name: string; readonly label: string; readonly expiry: bigint }> = []
    for (const name of names) {
      if (excluded.has(name)) continue

      const label = name.slice(0, -".eth".length)
      const expiry = yield* read(`nameExpires(${label})`, () => v1.baseRegistrar.read.nameExpires([labelId(label)]))
      // Registered or in the 90-day grace period.
      if (expiry === BigInt("0") || expiry + days(BigInt("90")) <= now) continue
      const status = yield* read(`getStatus(${label})`, () => v2.ethRegistry.read.getStatus([labelId(label)]))
      if (status !== 0) continue

      reservations.push({ name, label, expiry: expiry + BigInt("1") + days(BigInt("62")) })
    }

    // The BatchRegistrar's limit per call is gas, not a count: chunks keep each call small.
    for (let start = 0; start < reservations.length; start += 25) {
      const chunk = reservations.slice(start, start + 25)
      yield* ctx.send({
        account: moduleDeployer("ensV2"),
        to: v2.batchRegistrar.address,
        data: encodeFunctionData({
          abi: v2.batchRegistrar.abi,
          functionName: "batchRegister",
          args: [
            zeroAddress,
            v2.ensV1Resolver.address,
            chunk.map(({ label }) => label),
            chunk.map(({ expiry }) => expiry)
          ]
        })
      })
    }

    const reserved = new Set(reservations.map(({ name }) => name))
    for (const fixture of selected) {
      const found = facts.get(fixture.id)
      if (found === undefined) continue

      const name = String(found["name"])
      const ancestor = secondLevel(fixture.id)
      if (reserved.has(name)) facts.set(fixture.id, { ...found, premigrated: true })
      else if (ancestor !== undefined && reserved.has(ancestor)) {
        facts.set(fixture.id, { ...found, belowPremigrated: true })
      }
    }

    return { facts: Object.fromEntries(facts) }
  })
})
