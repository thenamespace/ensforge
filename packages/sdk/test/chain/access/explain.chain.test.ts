import { assert } from "@effect/vitest"
import { Permission } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { getAddress } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "../writes/writes.test-utils.ts"

// One action's holders, as `address via` pairs, and the asked account's answer.
const actionOf = (explanation: Permission.Explanation, action: Permission.Action) => {
  const found = explanation.actions.find((entry) => JSON.stringify(entry.action) === JSON.stringify(action))
  assert.isDefined(found, `no ${JSON.stringify(action)} action`)
  const entry = found as Permission.ActionExplanation

  return { ...entry, who: entry.holders.map((holder) => `${holder.address} ${holder.via}`) }
}

DevnetTest.layer(Mainnet, { isolate: true })("Permission.explain on the Mainnet devnet", (it) => {
  it.effect(
    "names the registrant and the manager of an ENSv1 name for what each controls, whoever asks",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("v1.unwrapped.manager")
        const alice = getAddress(accounts.alice.address)
        const bob = getAddress(accounts.bob.address)

        const explanation = yield* Permission.explain({ name, account: accounts.user.address }).pipe(
          Effect.provide(layer)
        )
        const transfer = actionOf(explanation, "transfer")
        const reclaim = actionOf(explanation, "reclaim")
        const setResolver = actionOf(explanation, "setResolver")
        const setManager = actionOf(explanation, "setManager")
        const avatar = actionOf(explanation, { record: "text", key: "avatar" })

        assert.strictEqual(explanation.holdersFrom, "chain")
        assert.deepStrictEqual(transfer.who, [`${alice} owner`])
        assert.deepStrictEqual(reclaim.who, [`${alice} owner`])
        assert.deepStrictEqual(setResolver.who, [`${bob} owner`])
        assert.sameMembers(setManager.who, [`${alice} owner`, `${bob} owner`])
        assert.deepStrictEqual(avatar.who, [`${bob} owner`])
        assert.strictEqual(reclaim.account?.allowed, false)
        assert.strictEqual(reclaim.account?.allowed === false ? reclaim.account.error?.reason._tag : null, "NotOwner")
        assert.deepInclude(setResolver.account, { allowed: false, hca: null })
      }),
    { meta: { cases: ["A12", "M:D2", "M:D3"] } }
  )

  it.effect(
    "reports an action a burned fuse closes as blocked, with no holder",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("v1.wrapped.locked.cannot-approve")

        const explanation = yield* Permission.explain({ name }).pipe(Effect.provide(layer))
        const approve = actionOf(explanation, "approve")
        const setResolver = actionOf(explanation, "setResolver")

        assert.includeMembers([...explanation.fuses], ["cannotUnwrap", "cannotApprove"])
        assert.deepStrictEqual(approve.who, [])
        assert.isNotNull(approve.blocked)
        assert.deepStrictEqual(setResolver.who, [`${getAddress(accounts.alice.address)} owner`])
        assert.isNull(setResolver.blocked)
      }),
    { meta: { cases: ["A12", "W11"] } }
  )

  it.effect(
    "lists an ENSv2 role holder for its role only, and the roles an account lacks",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.roles")
        const alice = getAddress(accounts.alice.address)
        const carol = getAddress(accounts.carol.address)

        const explanation = yield* Permission.explain({ name, account: carol }).pipe(Effect.provide(layer))
        const setResolver = actionOf(explanation, "setResolver")
        const unregister = actionOf(explanation, "unregister")
        const grantRoles = actionOf(explanation, "grantRoles")

        assert.strictEqual(explanation.protocol, "v2")
        assert.sameMembers(setResolver.who, [`${alice} roles`, `${carol} roles`])
        assert.notInclude(unregister.who, `${carol} roles`)
        assert.include(grantRoles.who, `${alice} roles`)
        assert.strictEqual(setResolver.account?.allowed, true)
        assert.deepInclude(unregister.account, { allowed: false, missing: ["unregister"] })
        assert.strictEqual(grantRoles.account?.allowed, false)
      }),
    { meta: { cases: ["A12", "M:D7"] } }
  )

  it.effect(
    "answers a PermissionedResolver key role for that key only",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("records.v2.partial-roles")
        const carol = getAddress(accounts.carol.address)

        const explanation = yield* Permission.explain({
          name,
          account: carol,
          records: { texts: ["url", "description"] }
        }).pipe(Effect.provide(layer))
        const url = actionOf(explanation, { record: "text", key: "url" })
        const description = actionOf(explanation, { record: "text", key: "description" })

        assert.include(url.who, `${carol} roles`)
        assert.isNotNull(url.holders.find((holder) => holder.address === carol)?.resource)
        assert.deepInclude(description.account, { allowed: false, missing: ["setText"] })
      }),
    { meta: { cases: ["A12", "M:B6"] } }
  )

  it.effect(
    "points an account to its HCA when only the HCA manages the name",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { facts, name } = yield* l1.fixtures.byId("account.hca.manager")
        const hca = getAddress(String(facts["manager"]))

        const explanation = yield* Permission.explain({ name, account: accounts.alice.address }).pipe(
          Effect.provide(layer)
        )
        const setResolver = actionOf(explanation, "setResolver")

        assert.strictEqual(explanation.hca, hca)
        assert.deepInclude(setResolver.account, { allowed: false, hca })
        assert.deepStrictEqual(setResolver.who, [`${hca} owner`])
      }),
    { meta: { cases: ["A12", "M:D9"] } }
  )

  it.effect(
    "fails with IndexerNotConfigured when asked for indexed holders without an indexer",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.roles")

        const error = yield* Permission.explain({ name, holders: "indexer" }).pipe(Effect.provide(layer), Effect.flip)

        assert.strictEqual(error._tag === "ConfigError" ? error.reason._tag : error._tag, "IndexerNotConfigured")
      }),
    { meta: { cases: ["A12"] } }
  )
})
