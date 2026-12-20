import { assert } from "@effect/vitest"
import { Abis, Roles } from "@ensforge/contracts"
import type { Plan } from "@ensforge/sdk"
import { Migration, Name, PrimaryName, Registration, Registry, Write } from "@ensforge/sdk/effect"
import { ChainClock } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import { encodeFunctionData, hexToBigInt, labelhash, namehash } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { funds } from "../registration/registration.test-utils.ts"
import { signerOn } from "../writes/writes.test-utils.ts"

const ids = (plan: Plan.Plan) => plan.steps.map((step) => step.id)

// The plan's steps up to and including its transfers, as a send interrupted right after them leaves it.
const throughTransfer = (plan: Plan.Plan): Plan.Plan => {
  const steps = plan.steps.slice(0, plan.steps.findIndex((step) => step.id === "migrate") + 1)

  return { ...plan, steps, calls: steps.flatMap((step) => step.calls) }
}

DevnetTest.layer(Mainnet)("Migration.migrate on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "migrates unwrapped and wrapped names, leaving the ENSv1 husk to the Graveyard",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const unwrapped = yield* l1.fixtures.byId("v2.reserved")
          const wrapped = yield* l1.fixtures.byId("v1.wrapped")

          for (const [name, route] of [[unwrapped.name, "unwrapped"], [wrapped.name, "wrapped-unlocked"]] as const) {
            const before = yield* Migration.get({ name, account: accounts.alice.address }).pipe(Effect.provide(layer))
            const result = yield* Write.send(Migration.migrate({ names: name, resolver: "keep" }))
              .pipe(Effect.provide(layer))
            const after = yield* Name.get({ name }).pipe(Effect.provide(layer))
            const husk = yield* l1.use((client) =>
              client.readContract({
                address: l1.ensV1.registry.address,
                abi: Abis.v1.ensRegistry,
                functionName: "owner",
                args: [namehash(name)]
              })
            )
            const wasReserved = yield* l1.use((client) =>
              client.readContract({
                address: l1.ensV2.ethRegistry.address,
                abi: Abis.v2.permissionedRegistry,
                functionName: "hasRoles",
                args: [after.tokenId ?? 0n, Roles.registry.wasReserved, accounts.alice.address]
              })
            )

            assert.strictEqual(before.route, route)
            assert.deepStrictEqual(ids(result.plan), ["migrate"])
            assert.deepInclude(after, { kind: "v2-migrated", migrated: true, owner: accounts.alice.address })
            // The name keeps its reservation's expiry exactly.
            assert.strictEqual(after.expiry, before.reservationExpiry)
            assert.strictEqual(husk, l1.ensV2.graveyard.address)
            assert.isTrue(wasReserved)
            assert.deepStrictEqual(result.value.names.map((entry) => entry.name), [name])
          }
        }),
      { meta: { cases: ["M:A20", "M:A21", "O27", "M06", "T07"] } }
    )

    it.effect(
      "budgets each step at least the gas its transaction used",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const family = yield* l1.fixtures.byId("migration.run.family")
          const controlled = String(family.facts["controlled"])

          const result = yield* Write.send(
            Migration.migrate({ names: { name: family.name, subnames: [controlled] }, resolver: "keep" })
          ).pipe(Effect.provide(layer))

          assert.strictEqual(result.receipts.length, result.plan.steps.length)
          result.plan.steps.forEach((step, index) => {
            const used = result.receipts[index]?.gasUsed ?? 0n

            assert.isTrue(used <= (step.gas ?? 0n), `${step.id}: ${used} used, ${step.gas} budgeted`)
          })
        })
    )

    it.effect(
      "migrates a locked name into a WrapperRegistry, then its locked child",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const bob = yield* signerOn(accounts.bob)
          const parent = yield* l1.fixtures.byId("v1.wrapped.locked")
          const child = yield* l1.fixtures.byId("v1.wrapped.sub.locked")

          yield* Write.send(Migration.migrate({ names: parent.name, resolver: "keep" })).pipe(Effect.provide(layer))
          const registry = yield* Registry.get({ name: parent.name }).pipe(Effect.provide(layer))
          const status = yield* Migration.get({ name: child.name, account: accounts.bob.address })
            .pipe(Effect.provide(bob.layer))
          yield* Write.send(Migration.migrate({ names: child.name, resolver: "keep" })).pipe(Effect.provide(bob.layer))
          const migrated = yield* Name.get({ name: child.name }).pipe(Effect.provide(layer))

          assert.strictEqual(registry?.kind, "wrapper")
          assert.strictEqual(status.route, "locked-child")
          assert.deepInclude(migrated, { kind: "v2-migrated", owner: accounts.bob.address })
          assert.strictEqual(migrated.registry, registry?.address)
        }),
      { meta: { cases: ["M:A22", "O28"] } }
    )

    it.effect(
      "migrates a locked child listed before its locked parent, parent first",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const family = yield* l1.fixtures.byId("migration.run.family")
          const child = String(family.facts["child"])

          const result = yield* Write.send(Migration.migrate({ names: [child, family.name], resolver: "keep" }))
            .pipe(Effect.provide(layer))
          const states = yield* Effect.forEach([family.name, child], (name) => Name.get({ name }))
            .pipe(Effect.provide(layer))

          assert.deepStrictEqual(ids(result.plan), ["migrate", "migrate-children-1"])
          for (const state of states) {
            assert.deepInclude(state, { kind: "v2-migrated", owner: accounts.alice.address }, state.name)
          }
        }),
      { meta: { cases: ["M20"] } }
    )

    it.effect(
      "registers a locked name's controlled subnames in its WrapperRegistry once it migrated",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const family = yield* l1.fixtures.byId("migration.run.family")
          const controlled = String(family.facts["controlled"])

          const result = yield* Write.send(
            Migration.migrate({ names: { name: family.name, subnames: [controlled] }, resolver: "keep" })
          ).pipe(Effect.provide(layer))
          const registry = yield* Registry.get({ name: family.name }).pipe(Effect.provide(layer))
          const recreated = yield* Name.get({ name: controlled }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(ids(result.plan), ["migrate", "wrapped-subnames"])
          assert.include(result.plan.warnings.map((warning) => warning.code), "NOT_ATOMIC")
          assert.deepInclude(recreated, { kind: "v2-native", owner: accounts.bob.address })
          assert.strictEqual(recreated.registry, registry?.address)
        }),
      { meta: { cases: ["M20"] } }
    )

    it.effect(
      "finishes an interrupted migration's subnames with Write.resume",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const family = yield* l1.fixtures.byId("migration.run.family")
          const controlled = String(family.facts["controlled"])
          const plan = yield* Write.prepare(
            Migration.migrate({ names: { name: family.name, subnames: [controlled] }, resolver: "keep" })
          ).pipe(Effect.provide(layer))
          const transferred = yield* Deferred.make<void>()
          const fiber = yield* Effect.forkChild(
            Write.send(plan, {
              onStep: (event) => {
                if (event.status === "confirmed" && event.step.id === "migrate") {
                  Deferred.doneUnsafe(transferred, Exit.void)
                }
              }
            }).pipe(Effect.provide(layer))
          )
          // The wallet goes away once the transfer is mined.
          yield* Deferred.await(transferred)
          yield* Fiber.interrupt(fiber)

          yield* Write.resume({ id: plan.id }).pipe(Effect.provide(layer))
          const recreated = yield* Name.get({ name: controlled }).pipe(Effect.provide(layer))

          assert.deepInclude(recreated, { kind: "v2-native", owner: accounts.bob.address })
        }),
      { meta: { cases: ["M20"] } }
    )

    it.effect(
      "finishes a migration stopped after its transfer with resume, once; again is AlreadyMigrated",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const family = yield* l1.fixtures.byId("migration.run.family")
          const controlled = String(family.facts["controlled"])
          const options = { names: { name: family.name, subnames: [controlled] }, resolver: "keep" } as const
          const plan = yield* Write.prepare(Migration.migrate(options)).pipe(Effect.provide(layer))
          yield* Write.send(throughTransfer(plan)).pipe(Effect.provide(layer))

          const again = yield* Effect.flip(Write.prepare(Migration.migrate(options))).pipe(Effect.provide(layer))
          const resumed = yield* Write.send(Migration.migrate({ ...options, resume: true })).pipe(Effect.provide(layer))
          const recreated = yield* Name.get({ name: controlled }).pipe(Effect.provide(layer))
          const finished = yield* Effect.flip(Write.prepare(Migration.migrate({ ...options, resume: true })))
            .pipe(Effect.provide(layer))

          assert.strictEqual(again._tag === "MigrationError" ? again.reason._tag : again._tag, "AlreadyMigrated")
          assert.deepStrictEqual(ids(resumed.plan), ["wrapped-subnames"])
          assert.deepInclude(recreated, { kind: "v2-native", owner: accounts.bob.address })
          assert.strictEqual(
            finished._tag === "MigrationError" ? finished.reason._tag : finished._tag,
            "AlreadyMigrated"
          )
        }),
      { meta: { cases: ["M20"] } }
    )

    it.effect(
      "resumes a migrated parent and migrates its locked child in one plan",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const family = yield* l1.fixtures.byId("migration.run.family")
          const child = String(family.facts["child"])
          const controlled = String(family.facts["controlled"])
          const parent = { name: family.name, subnames: [controlled] }
          const plan = yield* Write.prepare(Migration.migrate({ names: parent, resolver: "keep" }))
            .pipe(Effect.provide(layer))
          yield* Write.send(throughTransfer(plan)).pipe(Effect.provide(layer))

          const result = yield* Write.send(
            Migration.migrate({ names: [parent, child], resolver: "keep", resume: true })
          )
            .pipe(Effect.provide(layer))
          const migrated = yield* Name.get({ name: child }).pipe(Effect.provide(layer))
          const recreated = yield* Name.get({ name: controlled }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(ids(result.plan), ["migrate", "wrapped-subnames"])
          assert.deepInclude(migrated, { kind: "v2-migrated", owner: accounts.alice.address })
          assert.deepInclude(recreated, { kind: "v2-native", owner: accounts.bob.address })
        }),
      { meta: { cases: ["M20"] } }
    )

    it.effect(
      "migrates a name late in grace, after its reservation lapsed, with a renewal first",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          yield* l1.fund({ address: accounts.alice.address, tokens: { [l1.ensV2.paymentTokens.usdc]: funds } })
          const { name } = yield* l1.fixtures.byId("migration.run.grace")
          const before = yield* Migration.get({ name, account: accounts.alice.address }).pipe(Effect.provide(layer))
          const lapsed = (before.reservationExpiry ?? 0n) + Registration.days(1)

          yield* ChainClock.warp(Mainnet, lapsed)
          const late = yield* Migration.get({ name, account: accounts.alice.address }).pipe(Effect.provide(layer))
          const result = yield* Write.send(
            Migration.migrate({ names: name, resolver: "keep", renew: { duration: Registration.years(1) } })
          ).pipe(Effect.provide(layer))
          const migrated = yield* Name.get({ name }).pipe(Effect.provide(layer))

          assert.isBelow(Number(lapsed), Number((before.expiry ?? 0n) + Registration.days(90)))
          assert.deepStrictEqual(late.blockers, ["expired"])
          assert.deepStrictEqual(ids(result.plan).slice(-1), ["migrate"])
          assert.include(ids(result.plan), "renew")
          assert.deepInclude(migrated, { kind: "v2-migrated", owner: accounts.alice.address })
        }),
      { meta: { cases: ["T08"] } }
    )

    it.effect(
      "migrates for the registrant when another account is the manager",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v1.unwrapped.manager")

          yield* Write.send(Migration.migrate({ names: name, resolver: "keep" })).pipe(Effect.provide(layer))
          const migrated = yield* Name.get({ name }).pipe(Effect.provide(layer))

          assert.deepInclude(migrated, { kind: "v2-migrated", owner: accounts.alice.address })
        }),
      { meta: { cases: ["M17"] } }
    )

    it.effect(
      "keeps the owner's primary name on a name it migrates",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("records.v1")
          yield* Write.send(PrimaryName.set({ name })).pipe(Effect.provide(layer))

          yield* Write.send(Migration.migrate({ names: name, resolver: "keep" })).pipe(Effect.provide(layer))
          const migrated = yield* Name.get({ name }).pipe(Effect.provide(layer))
          const primary = yield* PrimaryName.get({ address: accounts.alice.address }).pipe(Effect.provide(layer))

          assert.strictEqual(migrated.kind, "v2-migrated")
          assert.strictEqual(primary, name)
        }),
      { meta: { cases: ["M16"] } }
    )

    it.effect(
      "fails VerificationFailed when the names differ from the plan once it confirmed",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v2.reserved")
          const label = name.slice(0, -".eth".length)
          // Sent in the same plan after the migration: the name ends up with another resolver than the plan's.
          const repoint = Write.fromCalls({
            calls: [{
              to: l1.ensV2.ethRegistry.address,
              data: encodeFunctionData({
                abi: Abis.v2.permissionedRegistry,
                functionName: "setResolver",
                args: [hexToBigInt(labelhash(label)), accounts.bob.address]
              })
            }]
          })

          const error = yield* Effect.flip(Write.send([Migration.migrate({ names: name, resolver: "keep" }), repoint]))
            .pipe(Effect.provide(layer))

          assert.strictEqual(error._tag, "MigrationError")
          if (error._tag === "MigrationError" && error.reason._tag === "VerificationFailed") {
            assert.deepStrictEqual(error.reason.differences.map((difference) => difference.field), ["resolver"])
          } else {
            assert.fail(`expected VerificationFailed, got ${error.message}`)
          }
        })
    )
  })
})
