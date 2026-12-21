import { assert } from "@effect/vitest"
import { Approval, Name, Records, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { zeroAddress } from "viem"

import { signerOn } from "../writes/writes.test-utils.ts"

DevnetTest.layer(Mainnet, { isolate: true })("Approval on the Mainnet devnet", (it) => {
  it.effect(
    "reads an ENSv2 operator by name and by contract, and revokes it",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.carol)
        const { name } = yield* l1.fixtures.byId("v2.operator")
        const state = yield* Name.get({ name }).pipe(Effect.provide(layer))
        const query = { owner: Accounts.carol.address, operator: Accounts.operator.address }

        const byName = yield* Approval.getOperator({ ...query, name }).pipe(Effect.provide(layer))
        const byContract = yield* Approval.getOperator({ ...query, contract: state.registry ?? zeroAddress }).pipe(
          Effect.provide(layer)
        )
        yield* Write.send(Approval.setOperator({ name, operator: Accounts.operator.address, approved: false })).pipe(
          Effect.provide(layer)
        )
        const revoked = yield* Approval.getOperator({ ...query, name }).pipe(Effect.provide(layer))

        assert.isTrue(byName)
        assert.isTrue(byContract)
        assert.isFalse(revoked)
      }),
    { meta: { cases: ["W28", "M:D4"] } }
  )

  it.effect(
    "reads ENSv1 operators on the registry, the registrar and the NameWrapper, and approves one on the NameWrapper",
    () =>
      Effect.gen(function*() {
        const { layer } = yield* signerOn(Accounts.alice)
        const query = { owner: Accounts.alice.address, operator: Accounts.operator.address }

        const [registry, registrar, wrapper] = yield* Effect.forEach(
          ["registry", "registrar", "wrapper"] as const,
          (contract) => Approval.getOperator({ ...query, contract })
        ).pipe(Effect.provide(layer))
        yield* Write.send(
          Approval.setOperator({ contract: "wrapper", operator: Accounts.operator.address, approved: true })
        )
          .pipe(Effect.provide(layer))
        const approved = yield* Approval.getOperator({ ...query, contract: "wrapper" }).pipe(Effect.provide(layer))

        assert.deepStrictEqual([registry, registrar, wrapper, approved], [true, true, false, true])
      }),
    { meta: { cases: ["M:D4"] } }
  )

  it.effect(
    "lets a wrapped name's approved address neither change it nor approve another, and clears the approval",
    () =>
      Effect.gen(function*() {
        const alice = yield* signerOn(Accounts.alice)
        const approved = yield* signerOn(Accounts.approved)
        const fixture = yield* alice.l1.fixtures.byId("v1.wrapped.approved")
        const { name } = fixture

        const before = yield* Approval.getToken({ name }).pipe(Effect.provide(alice.layer))
        const ttl = yield* Effect.flip(Write.prepare(Name.setTtl({ name, ttl: 60n }))).pipe(
          Effect.provide(approved.layer)
        )
        const reapproved = yield* Effect.flip(Write.prepare(Approval.setToken({ name, to: Accounts.bob.address })))
          .pipe(Effect.provide(approved.layer))
        yield* Write.send(Approval.setToken({ name, to: null })).pipe(Effect.provide(alice.layer))
        const after = yield* Approval.getToken({ name }).pipe(Effect.provide(alice.layer))

        assert.strictEqual(before, factAddress(fixture.facts, "approved"))
        assert.strictEqual(ttl._tag, "AuthorizationError")
        assert.strictEqual(reapproved.reason._tag, "NotOwner")
        assert.isNull(after)
      }),
    { meta: { cases: ["W12", "M:D5"] } }
  )

  it.effect(
    "refuses a token approval once cannotApprove is burned, and keeps the approval",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const fixture = yield* l1.fixtures.byId("v1.wrapped.locked.cannot-approve")

        const refused = yield* Effect.flip(Write.prepare(Approval.setToken({ name: fixture.name, to: null }))).pipe(
          Effect.provide(layer)
        )
        const kept = yield* Approval.getToken({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.strictEqual(refused.reason._tag, "FuseBurned")
        assert.strictEqual(kept, factAddress(fixture.facts, "approved"))
      }),
    { meta: { cases: ["W11"] } }
  )

  it.effect(
    "approves a resolver delegate that writes records, which a new owner voids",
    () =>
      Effect.gen(function*() {
        const alice = yield* signerOn(Accounts.alice)
        const bob = yield* signerOn(Accounts.bob)
        const seeded = yield* alice.l1.fixtures.byId("account.resolver-delegate")
        const { name } = yield* alice.l1.fixtures.byId("records.v1")
        const query = { name, delegate: Accounts.bob.address }

        const seededDelegate = yield* Approval.getDelegate({
          name: seeded.name,
          delegate: factAddress(seeded.facts, "delegate")
        }).pipe(Effect.provide(alice.layer))

        const notOwner = yield* Effect.flip(
          Write.prepare(Approval.setDelegate({ ...query, delegate: Accounts.carol.address, approved: true }))
        ).pipe(Effect.provide(bob.layer))
        yield* Write.send(Approval.setDelegate({ ...query, approved: true })).pipe(Effect.provide(alice.layer))
        const delegated = yield* Approval.getDelegate(query).pipe(Effect.provide(alice.layer))
        yield* Write.send(Records.set({ name, texts: { url: "https://bob.example" } })).pipe(
          Effect.provide(bob.layer)
        )
        const records = yield* Records.get({ name, texts: ["url"] }).pipe(Effect.provide(bob.layer))
        yield* Write.send(Name.transfer({ name, to: Accounts.carol.address })).pipe(Effect.provide(alice.layer))
        const afterTransfer = yield* Approval.getDelegate(query).pipe(Effect.provide(alice.layer))
        const asOldOwner = yield* Approval.getDelegate({ ...query, owner: Accounts.alice.address }).pipe(
          Effect.provide(alice.layer)
        )

        assert.isTrue(seededDelegate)
        assert.strictEqual(notOwner.reason._tag, "NotOwner")
        assert.isTrue(delegated)
        assert.strictEqual(records.texts["url"], "https://bob.example")
        assert.isFalse(afterTransfer)
        assert.isTrue(asOldOwner)
      }),
    { meta: { cases: ["A02", "M:D6"] } }
  )

  it.effect(
    "refuses delegates on a PermissionedResolver and token approvals on ENSv2 names",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.bob)
        const { name } = yield* l1.fixtures.byId("records.v2")

        const delegate = yield* Effect.flip(
          Write.prepare(Approval.setDelegate({ name, delegate: Accounts.carol.address, approved: true }))
        ).pipe(Effect.provide(layer))
        const delegated = yield* Approval.getDelegate({ name, delegate: Accounts.carol.address }).pipe(
          Effect.provide(layer)
        )
        const token = yield* Effect.flip(Approval.getToken({ name })).pipe(Effect.provide(layer))

        assert.strictEqual(delegate.reason._tag, "ResolverProfileUnsupported")
        assert.isFalse(delegated)
        assert.strictEqual(token.reason._tag, "UnsupportedProtocol")
      })
  )

  it.effect(
    "approves the registrar token of an ENSv1 name ENSv2 no longer reaches, which its owner still holds",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v1.unwrapped")

        yield* Write.send(Approval.setToken({ name, to: Accounts.bob.address })).pipe(Effect.provide(layer))
        const approved = yield* Approval.getToken({ name }).pipe(Effect.provide(layer))

        assert.strictEqual(approved, Accounts.bob.address)
      }),
    { meta: { cases: ["O19"] } }
  )
})
