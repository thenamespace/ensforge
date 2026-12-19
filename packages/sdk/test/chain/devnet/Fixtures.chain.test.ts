import { assert } from "@effect/vitest"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { namehash } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"

DevnetTest.layer(Mainnet)("Fixtures on the Mainnet devnet", (it) => {
  it.effect("selects seeded fixtures by ID, catalog case and tags", () =>
    Effect.gen(function*() {
      const { fixtures } = yield* Devnet.chain(Mainnet, "l1")

      const hca = yield* fixtures.byId("account.hca")
      const forCase = yield* fixtures.forCase("A03")
      const one = yield* fixtures.one({ kind: "account", account: "hca" })
      const where = yield* fixtures.where({ kind: "account" })

      assert.strictEqual(hca.node, namehash(hca.name))
      assert.strictEqual(hca.facts["owner"], accounts.alice.address)
      assert.deepStrictEqual(forCase.map(({ id }) => id), ["account.eip7702"])
      assert.strictEqual(one, hca)
      assert.isTrue(where.length > 1 && where.every(({ tags }) => tags["kind"] === "account"))
    }))

  it.effect("fails to select a fixture that is not seeded, or tags that match several", () =>
    Effect.gen(function*() {
      const { fixtures } = yield* Devnet.chain(Mainnet, "l1")

      const unknown = yield* Effect.flip(fixtures.byId("account.unknown"))
      const several = yield* Effect.flip(fixtures.one({ kind: "account" }))

      assert.strictEqual(unknown._tag, "FixtureError")
      assert.strictEqual(several._tag, "FixtureError")
    }))

  it.effect("seeds each fixture once, for the Mainnet profile", () =>
    Effect.gen(function*() {
      const { fixtures } = yield* Devnet.chain(Mainnet, "l1")

      const ids = fixtures.manifest.fixtures.map(({ id }) => id)

      assert.strictEqual(new Set(ids).size, ids.length)
      assert.strictEqual(fixtures.manifest.profile, "mainnet")
    }))
})
