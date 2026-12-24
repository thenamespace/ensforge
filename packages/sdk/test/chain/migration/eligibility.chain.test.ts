import { assert } from "@effect/vitest"
import { Roles } from "@ensforge/contracts"
import type { Migration as Migrations } from "@ensforge/sdk"
import { Migration, Role, Wrapper, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { ChainClock } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { type Address, pad, zeroAddress } from "viem"
import { getTransactionCount } from "viem/actions"

import { signerOn } from "../writes/writes.test-utils.ts"

// ERC-1967's implementation slot: where a VerifiableFactory proxy keeps its implementation.
const implementationSlot = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"

// The reason and blockers `Write.prepare` refuses a migration with, before anything is signed.
const refusal = (options: Migrations.migrate.Options) =>
  Effect.map(Effect.flip(Write.prepare(Migration.migrate(options))), (error) => ({
    tag: error.reason._tag,
    name: error.reason._tag === "NotEligible" ? error.reason.name : undefined,
    blockers: error.reason._tag === "NotEligible" ? error.reason.blockers : undefined
  }))

DevnetTest.layer(Mainnet, { isolate: true })(
  "Migration.get and the migration's eligibility on the Mainnet devnet",
  (it) => {
    it.effect(
      "reads an eligible unwrapped name: its route, holder, manager, resolver plan and ENSv2 state after",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(Accounts.alice)
          const { name } = yield* l1.fixtures.byId("v1.unwrapped.manager")

          const status = yield* Migration.get({ name }).pipe(Effect.provide(layer))

          assert.deepInclude(status, {
            name,
            status: "eligible",
            route: "unwrapped",
            blockers: [],
            owner: Accounts.alice.address,
            manager: Accounts.bob.address,
            fuses: null,
            discovered: null
          })
          assert.deepStrictEqual(status.resolver, { current: l1.ensV1.publicResolver.address, plan: "new" })
          assert.strictEqual(status.after.registry, l1.ensV2.ethRegistry.address)
          assert.strictEqual(status.after.expiry, status.reservationExpiry)
          assert.deepStrictEqual(status.after.roles, Role.toNames(Roles.registryBitmaps.registration, "registry"))
        }),
      { meta: { cases: ["M:A3"] } }
    )

    it.effect(
      "names what blocks a name: no reservation, a frozen approval, cannotTransfer, a desynced wrapper, another holder",
      () =>
        Effect.gen(function*() {
          const alice = yield* signerOn(Accounts.alice)
          const bob = yield* signerOn(Accounts.bob)
          const blockersOf = (id: string, layer = alice.layer) =>
            Effect.flatMap(
              alice.l1.fixtures.byId(id),
              ({ name }) => Effect.map(Migration.get({ name }).pipe(Effect.provide(layer)), (status) => status.blockers)
            )

          const blockers = yield* Effect.all([
            blockersOf("v1.unwrapped"),
            blockersOf("v1.wrapped.locked.cannot-approve"),
            blockersOf("v1.wrapped.locked.cannot-transfer"),
            blockersOf("v1.wrapped.desynced"),
            blockersOf("v1.unwrapped.manager", bob.layer)
          ])

          assert.deepStrictEqual(blockers, [
            ["not-reserved"],
            ["frozen-approval"],
            ["cannot-transfer"],
            ["wrapper-out-of-sync"],
            ["not-owner"]
          ])
        }),
      { meta: { cases: ["O19", "W11", "M08", "M:A8", "O08"] } }
    )

    it.effect(
      "reads a migrated name as migrated and an ENSv2 name as not required, with nothing to discover",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(Accounts.alice)
          const migrated = yield* l1.fixtures.byId("migration.unwrapped")
          const native = yield* l1.fixtures.byId("v2.registered")

          const statuses = yield* Effect.all([
            Migration.get({ name: migrated.name }),
            Migration.get({ name: native.name })
          ]).pipe(Effect.provide(layer))

          assert.deepStrictEqual(statuses.map((status) => [status.status, status.route, status.discovered]), [
            ["migrated", null, null],
            ["not-required", null, null]
          ])
        }),
      { meta: { cases: ["M:A20"] } }
    )

    it.effect(
      "reads a locked child's route into its parent's WrapperRegistry, predicted through the controller's factory",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(Accounts.bob)
          const { facts } = yield* l1.fixtures.byId("migration.locked")
          const child = String(facts["child"])

          const status = yield* Migration.get({ name: child }).pipe(Effect.provide(layer))

          assert.deepInclude(status, { status: "eligible", route: "locked-child", owner: Accounts.bob.address })
          assert.strictEqual(status.after.registry, facts["wrapperRegistry"])
          assert.strictEqual(status.after.subregistry, "wrapper-registry")
          assert.deepStrictEqual(status.after.roles, ["setResolver", "setResolverAdmin", "canTransferAdmin"])
        }),
      { meta: { cases: ["M:A22"] } }
    )

    it.effect(
      "refuses a locked child whose parent registry is not the WrapperRegistry the parent's migration created",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(Accounts.bob)
          const { facts } = yield* l1.fixtures.byId("migration.locked")
          const child = String(facts["child"])
          const registry = facts["wrapperRegistry"] as Address
          // The parent's registry proxy now runs a UserRegistry: it is no WrapperRegistry.
          yield* l1.use((client) =>
            client.setStorageAt({
              address: registry,
              index: implementationSlot,
              value: pad(l1.ensV2.userRegistryImplementation.address)
            })
          )

          const status = yield* Migration.get({ name: child }).pipe(Effect.provide(layer))
          const refused = yield* refusal({ names: child, resolver: "keep" }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(status.blockers, ["uncertified-parent-registry"])
          assert.deepStrictEqual(refused, {
            tag: "NotEligible",
            name: child,
            blockers: ["uncertified-parent-registry"]
          })
        }),
      { meta: { cases: ["M04"] } }
    )

    it.effect(
      "refuses blocked names before the wallet is asked, naming the first that cannot migrate in a batch",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(Accounts.alice)
          const valid = yield* l1.fixtures.byId("v1.unwrapped.manager")
          const unreserved = yield* l1.fixtures.byId("v1.unwrapped")
          const frozen = yield* l1.fixtures.byId("v1.wrapped.locked.cannot-approve")
          const untransferable = yield* l1.fixtures.byId("v1.wrapped.locked.cannot-transfer")
          const nonce = () => l1.use((client) => getTransactionCount(client, { address: Accounts.alice.address }))
          const before = yield* nonce()

          const refused = yield* Effect.all([
            refusal({ names: unreserved.name }),
            refusal({ names: frozen.name }),
            refusal({ names: [valid.name, untransferable.name] })
          ]).pipe(Effect.provide(layer))
          const sent = yield* Effect.flip(Write.send(Migration.migrate({ names: [valid.name, untransferable.name] })))
            .pipe(Effect.provide(layer))

          assert.deepStrictEqual(refused, [
            { tag: "NotEligible", name: unreserved.name, blockers: ["not-reserved"] },
            { tag: "NotEligible", name: frozen.name, blockers: ["frozen-approval"] },
            { tag: "NotEligible", name: untransferable.name, blockers: ["cannot-transfer"] }
          ])
          assert.strictEqual(sent.reason._tag, "NotEligible")
          assert.strictEqual(yield* nonce(), before)
        }),
      { meta: { cases: ["O19", "W11", "M01", "M08"] } }
    )

    it.effect(
      "refuses no names, an owner or resolver that is no address, the zero owner, and a resolver without code",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(Accounts.alice)
          const { name } = yield* l1.fixtures.byId("v1.unwrapped.manager")

          const refused = yield* Effect.forEach([
            { names: [] },
            { names: name, owner: "bob.eth" as Address },
            { names: name, owner: zeroAddress },
            { names: name, resolver: "default" as Address },
            { names: name, resolver: Accounts.carol.address }
          ], (options) => Effect.map(refusal(options), ({ tag }) => tag)).pipe(Effect.provide(layer))

          assert.deepStrictEqual(refused, [
            "InvalidName",
            "InvalidAddress",
            "InvalidAddress",
            "InvalidAddress",
            "ResolverNotDeployed"
          ])
        })
    )

    it.effect(
      "refuses an owner that cannot receive ERC-1155 tokens before anything is sent",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(Accounts.alice)
          const { name } = yield* l1.fixtures.byId("v1.unwrapped.manager")

          const refused = yield* refusal({ names: name, owner: l1.mocks.wallets.erc1155Rejecter.address }).pipe(
            Effect.provide(layer)
          )

          assert.deepStrictEqual(refused, { tag: "NotEligible", name, blockers: ["recipient-cannot-receive"] })
        }),
      { meta: { cases: ["M06"] } }
    )

    it.effect(
      "refuses a name the NameWrapper lost track of until Wrapper.sync, then reads it eligible",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(Accounts.alice)
          const { name } = yield* l1.fixtures.byId("v1.wrapped.desynced")

          const refused = yield* refusal({ names: name }).pipe(Effect.provide(layer))
          yield* Write.send(Wrapper.sync({ names: [name] })).pipe(Effect.provide(layer))
          const status = yield* Migration.get({ name }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(refused.blockers, ["wrapper-out-of-sync"])
          assert.deepInclude(status, { status: "eligible", route: "wrapped-unlocked", owner: Accounts.alice.address })
        }),
      { meta: { cases: ["O08"] } }
    )

    it.effect(
      "drops not-reserved late in grace, once the reservation lapsed, while a renewal can still revive it",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(Accounts.alice)
          const { name } = yield* l1.fixtures.byId("migration.run.grace")
          const early = yield* Migration.get({ name }).pipe(Effect.provide(layer))
          if (early.reservationExpiry === null) return assert.fail("the name has no reservation")

          yield* ChainClock.warp(Mainnet, early.reservationExpiry + 86_400n)
          const late = yield* Migration.get({ name }).pipe(Effect.provide(layer))
          const refused = yield* refusal({ names: name }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(early.blockers, ["expired"])
          assert.deepInclude(late, { blockers: ["expired"], reservationExpiry: null })
          assert.deepStrictEqual(refused.blockers, ["expired"])
        }),
      { meta: { cases: ["T08"] } }
    )
  }
)
