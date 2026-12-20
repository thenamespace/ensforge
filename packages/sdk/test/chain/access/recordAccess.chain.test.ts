import { assert } from "@effect/vitest"
import { Name, Permission, Records, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { toFunctionSelector } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "../writes/writes.test-utils.ts"

const selectorsOf = (
  plan: { readonly steps: ReadonlyArray<{ readonly calls: ReadonlyArray<{ readonly data: string }> }> }
) => plan.steps.flatMap((step) => step.calls).map((call) => call.data.slice(0, 10))

const grantSetterRoles = toFunctionSelector("grantSetterRoles(bytes,address)")
const grantRootRoles = toFunctionSelector("grantRootRoles(uint256,address)")
const revokeRoles = toFunctionSelector("revokeRoles(uint256,uint256,address)")

const avatar = { record: "text", key: "avatar" } as const

DevnetTest.layer(Mainnet)("Permission.setRecordAccess on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "grants one text key on the owner's PermissionedResolver, which the grantee then writes",
      () =>
        Effect.gen(function*() {
          const owner = yield* signerOn(accounts.bob)
          const grantee = yield* signerOn(accounts.carol)
          const { name } = yield* owner.l1.fixtures.byId("records.v2")

          const before = yield* Permission.check({ name, operation: avatar, account: accounts.carol.address }).pipe(
            Effect.provide(owner.layer)
          )
          const plan = yield* Write.prepare(
            Permission.setRecordAccess({ name, grantee: accounts.carol.address, records: { texts: ["avatar"] } })
          ).pipe(Effect.provide(owner.layer))
          yield* Write.send(plan).pipe(Effect.provide(owner.layer))
          const after = yield* Permission.get({
            name,
            account: accounts.carol.address,
            records: { texts: ["avatar", "description"] }
          }).pipe(Effect.provide(owner.layer))
          yield* Write.send(Records.set({ name, texts: { avatar: "https://carol.example/a.png" } })).pipe(
            Effect.provide(grantee.layer)
          )
          const written = yield* Records.get({ name, texts: ["avatar"] }).pipe(Effect.provide(owner.layer))

          assert.strictEqual(before.allowed, false)
          assert.deepStrictEqual(selectorsOf(plan), [grantSetterRoles])
          assert.deepStrictEqual(after.records?.texts, { avatar: true, description: false })
          assert.strictEqual(written.texts.avatar, "https://carol.example/a.png")
        }),
      { meta: { cases: ["M:B5"] } }
    )

    it.effect(
      "refuses access to all records without allowScopeWidening, and grants every setter at the root with it",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.bob)
          const { name } = yield* l1.fixtures.byId("records.v2")

          const refused = yield* Effect.flip(
            Write.prepare(Permission.setRecordAccess({ name, grantee: accounts.carol.address }))
          ).pipe(Effect.provide(layer))
          const plan = yield* Write.prepare(
            Permission.setRecordAccess({ name, grantee: accounts.carol.address, allowScopeWidening: true })
          ).pipe(Effect.provide(layer))
          yield* Write.send(plan).pipe(Effect.provide(layer))
          const after = yield* Permission.check({
            name,
            operation: { record: "data", key: "x" },
            account: accounts.carol.address
          })
            .pipe(Effect.provide(layer))

          assert.deepInclude(refused.reason, { _tag: "InvalidArgument", argument: "allowScopeWidening" })
          assert.deepStrictEqual(selectorsOf(plan), [grantRootRoles])
          assert.deepInclude(after, { allowed: true, via: "roles", resource: null })
        }),
      { meta: { cases: ["M:B5"] } }
    )

    it.effect(
      "refuses a grant by a holder without the admin role, and revokes a resource role",
      () =>
        Effect.gen(function*() {
          const owner = yield* signerOn(accounts.bob)
          const holder = yield* signerOn(accounts.carol)
          const { name } = yield* owner.l1.fixtures.byId("records.v2.partial-roles")
          const url = { record: "text", key: "url" } as const

          const refused = yield* Effect.flip(
            Write.prepare(
              Permission.setRecordAccess({ name, grantee: accounts.user.address, records: { texts: ["url"] } })
            )
          ).pipe(Effect.provide(holder.layer))
          const before = yield* Permission.check({ name, operation: url, account: accounts.carol.address }).pipe(
            Effect.provide(owner.layer)
          )
          const plan = yield* Write.prepare(
            Permission.setRecordAccess({
              name,
              grantee: accounts.carol.address,
              records: { texts: ["url"] },
              revoke: true
            })
          ).pipe(Effect.provide(owner.layer))
          yield* Write.send(plan).pipe(Effect.provide(owner.layer))
          const after = yield* Permission.check({ name, operation: url, account: accounts.carol.address }).pipe(
            Effect.provide(owner.layer)
          )

          assert.deepInclude(refused.reason, { _tag: "CannotGrantRoles", roleNames: ["setText"] })
          assert.deepInclude(before, { allowed: true, via: "roles" })
          assert.deepStrictEqual(selectorsOf(plan), [revokeRoles])
          assert.deepInclude(after, { allowed: false, missing: ["setText"] })
        }),
      { meta: { cases: ["M:B6", "M:D7"] } }
    )

    it.effect(
      "approves a PublicResolver delegate, who writes records until the name changes hands",
      () =>
        Effect.gen(function*() {
          const owner = yield* signerOn(accounts.alice)
          const delegate = yield* signerOn(accounts.carol)
          const { name } = yield* owner.l1.fixtures.byId("records.v1")
          const url = { record: "text", key: "url" } as const

          const narrow = yield* Effect.flip(
            Write.prepare(Permission.setRecordAccess({ name, grantee: accounts.carol.address }))
          ).pipe(Effect.provide(owner.layer))
          yield* Write.send(
            Permission.setRecordAccess({ name, grantee: accounts.carol.address, allowScopeWidening: true })
          ).pipe(Effect.provide(owner.layer))
          const granted = yield* Permission.check({ name, operation: url, account: accounts.carol.address }).pipe(
            Effect.provide(owner.layer)
          )
          yield* Write.send(Records.set({ name, texts: { url: "https://carol.example" } })).pipe(
            Effect.provide(delegate.layer)
          )
          const written = yield* Records.get({ name, texts: ["url"] }).pipe(Effect.provide(owner.layer))
          yield* Write.send(Name.setManager({ name, manager: accounts.bob.address })).pipe(Effect.provide(owner.layer))
          const voided = yield* Permission.check({ name, operation: url, account: accounts.carol.address }).pipe(
            Effect.provide(owner.layer)
          )

          assert.deepInclude(narrow.reason, { _tag: "InvalidArgument", argument: "allowScopeWidening" })
          assert.deepInclude(granted, { allowed: true, via: "delegate" })
          assert.strictEqual(written.texts.url, "https://carol.example")
          assert.deepInclude(voided, { allowed: false })
          assert.strictEqual(voided.allowed === false ? voided.error?.reason._tag : undefined, "NotOwner")
        }),
      { meta: { cases: ["A02", "M:D6"] } }
    )

    it.effect(
      "refuses a delegate approved by anyone but the owner, and the owner delegating to itself",
      () =>
        Effect.gen(function*() {
          const owner = yield* signerOn(accounts.alice)
          const stranger = yield* signerOn(accounts.user)
          const { name } = yield* owner.l1.fixtures.byId("v1.wrapped")
          const options = { name, allowScopeWidening: true } as const

          const notOwner = yield* Effect.flip(
            Write.prepare(Permission.setRecordAccess({ ...options, grantee: accounts.carol.address }))
          ).pipe(Effect.provide(stranger.layer))
          const self = yield* Effect.flip(
            Write.prepare(Permission.setRecordAccess({ ...options, grantee: accounts.alice.address }))
          ).pipe(Effect.provide(owner.layer))
          const granted = yield* Write.prepare(
            Permission.setRecordAccess({ ...options, grantee: accounts.carol.address })
          ).pipe(Effect.provide(owner.layer))

          assert.strictEqual(notOwner.reason._tag, "NotOwner")
          assert.deepInclude(self.reason, { _tag: "InvalidArgument", argument: "grantee" })
          assert.strictEqual(granted.steps.length, 1)
        }),
      { meta: { cases: ["R27"] } }
    )

    it.effect(
      "refuses record access on a resolver that takes no writes",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("resolver.frozen-2019")

          const refused = yield* Effect.flip(
            Write.prepare(
              Permission.setRecordAccess({ name, grantee: accounts.carol.address, allowScopeWidening: true })
            )
          ).pipe(Effect.provide(layer))

          assert.strictEqual(refused.reason._tag, "ResolverProfileUnsupported")
        }),
      { meta: { cases: ["R12"] } }
    )
  })
})
