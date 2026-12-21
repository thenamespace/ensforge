import { assert, layer } from "@effect/vitest"
import { Migration, Name, Wrapper, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"

import { accountOf } from "./accounts.test-utils.ts"
import { liveClient } from "./live.test-utils.ts"

const signer = accountOf("v1")

// ENSv1 `.eth` registration is closed on Sepolia (its controllers no longer control the BaseRegistrar, checked
// 2026-12-21), so this file reads names other people hold. Found on 2026-12-21 through the public bigname
// (`/v1/names?namespace=ens&parent=eth` and `/v1/events?type=migration`), then checked with `Migration.get`. Each
// expires after 2027-10. Replace one here if it changes state.
const names = {
  // Unwrapped ENSv1, registrar expiry 2027-10-30.
  unwrapped: "fix0new.eth",
  // Wrapped, emancipated but not locked, registrar expiry 2027-10-29.
  wrapped: "sovranty.eth",
  // Wrapped and locked (`cannotUnwrap`), held by Namespace, registrar expiry 2027-12-29.
  locked: "thenamespace.eth",
  // Migrated to ENSv2, expiry 2030-11-20.
  migrated: "questbot.eth"
} as const

layer(liveClient("v1"), { excludeTestServices: true })("ENSv1 names, migration and the wrapper on Sepolia", (it) => {
  it.effect("reads each ENSv1 name's migration route, blocked for the signer and eligible for its owner", () =>
    Effect.gen(function*() {
      const asSigner = yield* Effect.forEach(
        [names.unwrapped, names.wrapped, names.locked, names.migrated],
        (name) => Migration.get({ name })
      )
      const asOwner = yield* Effect.forEach(
        [names.unwrapped, names.wrapped, names.locked],
        (name) =>
          Effect.flatMap(Name.get({ name }), (state) => Migration.get({ name, account: state.owner ?? signer.address }))
      )

      assert.deepStrictEqual(asSigner.map(({ status, route, blockers }) => [status, route, blockers]), [
        ["blocked", "unwrapped", ["not-owner"]],
        ["blocked", "wrapped-unlocked", ["not-owner"]],
        ["blocked", "wrapped-locked", ["not-owner"]],
        ["migrated", null, []]
      ])
      assert.deepStrictEqual(asOwner.map(({ status, blockers }) => [status, blockers]), [
        ["eligible", []],
        ["eligible", []],
        ["eligible", []]
      ])
    }))

  it.effect("reads the NameWrapper's fuses of wrapped and locked names, and none for an unwrapped one", () =>
    Effect.gen(function*() {
      const unwrapped = yield* Wrapper.getFuses({ name: names.unwrapped })
      const wrapped = yield* Wrapper.getFuses({ name: names.wrapped })
      const locked = yield* Wrapper.getFuses({ name: names.locked })

      assert.isNull(unwrapped)
      assert.deepStrictEqual(wrapped?.burned, ["parentCannotControl", "isDotEth"])
      assert.deepStrictEqual(locked?.burned, ["cannotUnwrap", "parentCannotControl", "isDotEth"])
      assert.isFalse(Wrapper.hasFuse(wrapped?.fuses ?? 0, "cannotUnwrap"))
      assert.isTrue(Wrapper.hasFuse(locked?.fuses ?? 0, ["cannotUnwrap", "parentCannotControl"]))
    }))

  it.effect("places ENSv1 and migrated names on L1, with no L2 or off-chain location", () =>
    Effect.gen(function*() {
      const locations = yield* Effect.forEach(
        [names.unwrapped, names.wrapped, names.migrated],
        (name) => Name.getLocation({ name })
      )
      const states = yield* Effect.forEach(
        [names.unwrapped, names.wrapped, names.migrated],
        (name) => Name.get({ name })
      )

      assert.deepStrictEqual(locations, [null, null, null])
      assert.deepStrictEqual(states.map((state) => state.kind), ["v1-unwrapped", "v1-wrapped", "v2-migrated"])
    }))

  it.effect("refuses to migrate names the signer does not hold, and a migrated name, before sending", () =>
    Effect.gen(function*() {
      const refusals = yield* Effect.forEach(
        [names.unwrapped, names.wrapped, names.locked, names.migrated],
        (name) => Effect.flip(Write.prepare(Migration.migrate({ names: name })))
      )

      assert.deepStrictEqual(refusals.map((error) => [error._tag, error.reason._tag]), [
        ["MigrationError", "NotEligible"],
        ["MigrationError", "NotEligible"],
        ["MigrationError", "NotEligible"],
        ["MigrationError", "AlreadyMigrated"]
      ])
    }))

  it.effect("refuses NameWrapper writes on names the signer does not hold, before sending", () =>
    Effect.gen(function*() {
      const refusals = yield* Effect.forEach(
        [
          Wrapper.wrap({ name: names.unwrapped }),
          Wrapper.unwrap({ name: names.wrapped }),
          Wrapper.setFuses({ name: names.wrapped, fuses: ["cannotUnwrap"] }),
          Wrapper.setFuses({ name: names.locked, fuses: ["cannotTransfer"] })
        ],
        (write) => Effect.flip(Write.prepare(write))
      )

      assert.deepStrictEqual(
        refusals.map((error) => [error._tag, error.reason._tag]),
        Array.from({ length: 4 }, () => ["AuthorizationError", "NotOwner"])
      )
    }))
})
