import { assert, layer } from "@effect/vitest"
import { Approval, Permission, Records, Role, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"

import { accountOf } from "./accounts.test-utils.ts"
import { label, liveClient, register } from "./live.test-utils.ts"

const signer = accountOf("access")
const second = accountOf("access", "second")
const name = `${label("access", "name")}.eth`
const asSecond = liveClient("access", { role: "second" })

// The tests build on each other: the first registers the name, on the signer's shared PermissionedResolver.
layer(liveClient("access"), { excludeTestServices: true })("Role, Permission and Approval on Sepolia", (it) => {
  it.effect("reads the registrant's roles on a fresh name, and grants and revokes a role for another account", () =>
    Effect.gen(function*() {
      yield* register("access", { names: name })

      const owner = yield* Role.get({ account: signer.address, target: "registry", name })
      yield* Write.send(Role.grant({ target: "registry", name, grantee: second.address, roles: ["setResolver"] }))
      const granted = yield* Role.get({ account: second.address, target: "registry", name })
      const notAdmin = yield* Effect.flip(
        Write.prepare(Role.grant({ target: "registry", name, grantee: second.address, roles: ["canTransfer"] }))
      ).pipe(Effect.provide(asSecond))
      yield* Write.send(Role.revoke({ target: "registry", name, holder: second.address, roles: ["setResolver"] }))
      const revoked = yield* Role.get({ account: second.address, target: "registry", name })

      assert.isTrue(Role.has(owner.roles, ["setResolver", "setResolverAdmin", "canTransferAdmin"], "registry"))
      assert.deepStrictEqual(granted.names, ["setResolver"])
      assert.deepStrictEqual([notAdmin._tag, notAdmin.reason._tag], ["AuthorizationError", "CannotGrantRoles"])
      assert.strictEqual(revoked.roles, 0n)
    }))

  it.effect("reports what the owner and another account may do with the name", () =>
    Effect.gen(function*() {
      const owner = yield* Permission.get({ name, account: signer.address })
      const other = yield* Permission.check({ name, operation: "setResolver", account: second.address })
      const explanation = yield* Permission.explain({ name, account: second.address })
      const setResolver = explanation.actions.find((action) => action.action === "setResolver")

      assert.deepStrictEqual([owner.status, owner.can.setResolver, owner.can.transfer], ["registered", true, true])
      assert.strictEqual(other.allowed, false)
      assert.strictEqual(explanation.protocol, "v2")
      assert.strictEqual(setResolver?.account?.allowed, false)
      assert.include(setResolver?.holders.map((holder) => holder.address) ?? [], signer.address)
    }))

  it.effect("grants another account one text record, which it then writes, and refuses it another", () =>
    Effect.gen(function*() {
      yield* Write.send(Permission.setRecordAccess({ name, grantee: second.address, records: { texts: ["url"] } }))
      yield* Write.send(Records.set({ name, texts: { url: "https://second.example" } })).pipe(Effect.provide(asSecond))
      const url = yield* Records.getText({ name, key: "url" })
      const refused = yield* Effect.flip(Write.prepare(Records.set({ name, texts: { description: "no" } }))).pipe(
        Effect.provide(asSecond)
      )

      assert.strictEqual(url, "https://second.example")
      assert.strictEqual(refused._tag, "AuthorizationError")
    }))

  it.effect("approves another account as an operator on the name's registry, then revokes it", () =>
    Effect.gen(function*() {
      const query = { name, owner: signer.address, operator: second.address }

      yield* Write.send(Approval.setOperator({ name, operator: second.address, approved: true }))
      const approved = yield* Approval.getOperator(query)
      yield* Write.send(Approval.setOperator({ name, operator: second.address, approved: false }))
      const revoked = yield* Approval.getOperator(query)

      assert.isTrue(approved)
      assert.isFalse(revoked)
    }))

  it.effect("refuses token and delegate approvals an ENSv2 name on a PermissionedResolver cannot have", () =>
    Effect.gen(function*() {
      const token = yield* Effect.flip(Write.prepare(Approval.setToken({ name, to: second.address })))
      const delegate = yield* Effect.flip(
        Write.prepare(Approval.setDelegate({ name, delegate: second.address, approved: true }))
      )
      const delegated = yield* Approval.getDelegate({ name, delegate: second.address })

      assert.deepStrictEqual([token._tag, token.reason._tag], ["NameError", "UnsupportedProtocol"])
      assert.deepStrictEqual([delegate._tag, delegate.reason._tag], ["ResolverError", "ResolverProfileUnsupported"])
      assert.isFalse(delegated)
    }))
})
