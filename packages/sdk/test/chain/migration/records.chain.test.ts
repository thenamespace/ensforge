import { assert } from "@effect/vitest"
import { Abis, Roles } from "@ensforge/contracts"
import type { Migration as Migrations, Plan } from "@ensforge/sdk"
import { Migration, Name, Records, Resolver, Write } from "@ensforge/sdk/effect"
import { migrationResolverSalt } from "@ensforge/sdk/internal/migration/resolverStep"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { legacyContent } from "../../devnet/fixtures/migrationRecords.ts"
import { addresses } from "../../devnet/fixtures/values.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "../writes/writes.test-utils.ts"

const ids = (plan: Plan.Plan) => plan.steps.map((step) => step.id)
const codes = (plan: Plan.Plan) => plan.warnings.map((warning) => warning.code)

// The plan's steps up to and including its transfer, as a send interrupted right after it leaves it.
const throughTransfer = (plan: Plan.Plan): Plan.Plan => {
  const steps = plan.steps.slice(0, plan.steps.findIndex((step) => step.id === "migrate") + 1)

  return { ...plan, steps, calls: steps.flatMap((step) => step.calls) }
}

// The reason, and the blockers or keys, `Write.prepare` refuses a migration with.
const refusal = (options: Migrations.migrate.Options) =>
  Effect.map(Effect.flip(Write.prepare(Migration.migrate(options))), (error) => ({
    tag: error._tag === "MigrationError" ? error.reason._tag : error._tag,
    blockers: error._tag === "MigrationError" && error.reason._tag === "NotEligible" ? error.reason.blockers : []
  }))

const profile = (name: string) =>
  Records.get({ name, texts: ["url", "description"], addresses: ["eth", "btc"], contentHash: true })

DevnetTest.layer(Mainnet)("Migration.migrate records on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "copies records to a new resolver and keeps the ENSv1 manager",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("migration.records.public")
          const before = yield* profile(name).pipe(Effect.provide(layer))

          const result = yield* Write.send(
            Migration.migrate({ names: name, preserveManager: true, allowIncompleteRecords: true })
          ).pipe(Effect.provide(layer))
          const after = yield* profile(name).pipe(Effect.provide(layer))
          const migrated = yield* Name.get({ name }).pipe(Effect.provide(layer))
          const resolver = migrated.resolver as Address
          const managerRoles = yield* l1.use((client) =>
            Promise.all([
              client.readContract({
                address: l1.ensV2.ethRegistry.address,
                abi: Abis.v2.permissionedRegistry,
                functionName: "hasRoles",
                args: [migrated.tokenId ?? 0n, Roles.registry.setResolver, accounts.bob.address]
              }),
              client.readContract({
                address: resolver,
                abi: Abis.v2.permissionedResolver,
                functionName: "hasRootRoles",
                args: [Roles.resolver.setText, accounts.bob.address]
              }),
              client.readContract({
                address: resolver,
                abi: Abis.v2.permissionedResolver,
                functionName: "hasRootRoles",
                args: [Roles.resolver.setTextAdmin, accounts.bob.address]
              })
            ])
          )

          assert.deepStrictEqual(ids(result.plan), ["setup", "migrate", "manager"])
          assert.include(codes(result.plan), "RECORDS_MAY_BE_INCOMPLETE")
          assert.strictEqual(result.plan.deploys[0]?.address, resolver)
          assert.deepStrictEqual({ ...after, resolver: null }, { ...before, resolver: null })
          assert.strictEqual(after.addresses.btc, addresses.btcSegwitV0.text)
          assert.deepStrictEqual(managerRoles, [true, true, false])
        }),
      { meta: { cases: ["T08", "O30"] } }
    )

    it.effect(
      "fails closed without an indexer, and writes the records it is given instead",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("migration.records.public")
          const texts = { url: "https://given.example" }

          const refused = yield* refusal({ names: name }).pipe(Effect.provide(layer))
          const result = yield* Write.send(Migration.migrate({ names: { name, records: { texts } } }))
            .pipe(Effect.provide(layer))
          const after = yield* profile(name).pipe(Effect.provide(layer))

          assert.strictEqual(refused.tag, "RecordsUnknown")
          assert.notInclude(codes(result.plan), "RECORDS_MAY_BE_INCOMPLETE")
          assert.deepInclude(after, { texts: { url: texts.url, description: null } })
        })
    )

    it.effect(
      "copies a pre-ENSIP-7 resolver's content and ETH-only address, warning that it is custom",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("migration.records.legacy")

          const status = yield* Migration.get({ name }).pipe(Effect.provide(layer))
          const result = yield* Write.send(
            Migration.migrate({ names: name, resolver: "new", allowIncompleteRecords: true })
          ).pipe(Effect.provide(layer))
          const after = yield* profile(name).pipe(Effect.provide(layer))

          assert.strictEqual(status.resolver.plan, "keep")
          assert.include(codes(result.plan), "RECORDS_FROM_CUSTOM_RESOLVER")
          assert.deepInclude(after, {
            texts: { url: "https://mrec-legacy.example", description: null },
            addresses: { eth: accounts.alice.address, btc: null }
          })
          assert.strictEqual(after.contentHash?.uri, `bzz://${legacyContent.slice(2)}`)
        })
    )

    it.effect(
      "keeps an off-chain resolver without reading through its gateway",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const fixture = yield* l1.fixtures.byId("migration.records.offchain")
          const resolver = String(fixture.facts["resolver"])

          const status = yield* Migration.get({ name: fixture.name }).pipe(Effect.provide(layer))
          const kept = yield* Write.send(Migration.migrate({ names: fixture.name })).pipe(Effect.provide(layer))
          const migrated = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

          assert.strictEqual(status.resolver.plan, "keep")
          assert.deepStrictEqual(ids(kept.plan), ["migrate"])
          assert.strictEqual(migrated.resolver?.toLowerCase(), resolver.toLowerCase())
        }),
      { meta: { cases: ["X17"] } }
    )

    it.effect(
      "copies a locked name's records to PublicResolverV2 after the transfer, or refuses to leave them behind",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("migration.records.locked-resolver")
          const records = { texts: { url: "https://mrec-locked.example" }, addresses: { eth: accounts.alice.address } }

          const status = yield* Migration.get({ name }).pipe(Effect.provide(layer))
          const replayable = yield* refusal({ names: { name, records }, owner: accounts.bob.address })
            .pipe(Effect.provide(layer))
          const result = yield* Write.send(Migration.migrate({ names: { name, records } })).pipe(Effect.provide(layer))
          const migrated = yield* Name.get({ name }).pipe(Effect.provide(layer))
          const after = yield* profile(name).pipe(Effect.provide(layer))

          assert.strictEqual(status.resolver.plan, "public-v2")
          assert.deepStrictEqual(replayable.blockers, ["records-not-replayable"])
          assert.deepStrictEqual(ids(result.plan), ["migrate", "records-after"])
          assert.include(codes(result.plan), "RECORDS_AFTER_MIGRATION")
          assert.strictEqual(migrated.resolver, l1.ensV2.publicResolver.address)
          assert.deepInclude(after, { texts: { url: records.texts.url, description: null } })
        }),
      { meta: { cases: ["M07"] } }
    )

    it.effect(
      "migrates a locked name to another owner with an empty PublicResolverV2 when allowed",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("migration.records.locked-resolver")
          const records = { texts: { url: "https://mrec-locked.example" } }

          const result = yield* Write.send(
            Migration.migrate({ names: { name, records }, owner: accounts.bob.address, allowEmptyResolver: true })
          ).pipe(Effect.provide(layer))
          const migrated = yield* Name.get({ name }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(ids(result.plan), ["migrate"])
          assert.include(codes(result.plan), "RECORDS_NOT_COPIED")
          assert.deepInclude(migrated, { owner: accounts.bob.address, resolver: l1.ensV2.publicResolver.address })
        }),
      { meta: { cases: ["M07"] } }
    )

    it.effect(
      "resumes a locked name's PublicResolverV2 copy from given records",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("migration.records.locked-resolver")
          const records = { texts: { url: "https://mrec-locked.example" } }
          const plan = yield* Write.prepare(Migration.migrate({ names: { name, records } })).pipe(Effect.provide(layer))
          yield* Write.send(throughTransfer(plan)).pipe(Effect.provide(layer))

          const unknown = yield* refusal({ names: name, resume: true }).pipe(Effect.provide(layer))
          const resumed = yield* Write.send(Migration.migrate({ names: { name, records }, resume: true }))
            .pipe(Effect.provide(layer))
          const after = yield* profile(name).pipe(Effect.provide(layer))

          assert.strictEqual(unknown.tag, "RecordsUnknown")
          assert.deepStrictEqual(ids(resumed.plan), ["records-after"])
          assert.strictEqual(after.texts.url, records.texts.url)
        }),
      { meta: { cases: ["M07"] } }
    )

    it.effect(
      "re-checks a resolver an interrupted migration created before reusing it",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const conflicted = yield* l1.fixtures.byId("migration.records.public")
          const reused = yield* l1.fixtures.byId("migration.records.legacy")
          const records = { texts: { url: "https://reused.example" } }
          // The address the migration predicts for each name, taken by a resolver for bob, and by one for alice.
          yield* Write.send(
            Resolver.deploy({ salt: migrationResolverSalt(conflicted.node), owner: accounts.bob.address })
          )
            .pipe(Effect.provide(layer))
          const deployed = yield* Write.send(Resolver.deploy({ salt: migrationResolverSalt(reused.node) }))
            .pipe(Effect.provide(layer))

          const conflict = yield* refusal({ names: { name: conflicted.name, records }, resolver: "new" })
            .pipe(Effect.provide(layer))
          const reuse = yield* Write.prepare(
            Migration.migrate({ names: { name: reused.name, records }, resolver: "new" })
          ).pipe(Effect.provide(layer))

          assert.deepStrictEqual(conflict.blockers, ["resolver-conflict"])
          assert.deepStrictEqual(ids(reuse), ["records", "migrate"])
          assert.deepStrictEqual(reuse.deploys, [])
          assert.strictEqual(reuse.steps[0]?.calls[0]?.to, deployed.value.resolver)
        }),
      { meta: { cases: ["M06"] } }
    )
  })
})
