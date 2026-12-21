import { assert } from "@effect/vitest"
import { Migration } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Indexed } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { labelhash } from "viem"

import { indexedSigner } from "./bigname.test-utils.ts"
import { Bigname } from "./Bigname.ts"

// What `Migration.get` discovers through bigname: subnames at every depth and the record keys a migration copies. The
// tests only read, so they share the seeded fixtures.
DevnetTest.layer(Indexed)("Migration.get discovery through bigname", (it) => {
  it.layer(Bigname.layer, { timeout: "45 minutes" })((it) => {
    it.effect(
      "discovers subnames below subnames, parents first, keeping a label the indexer knows only by its hash",
      () =>
        Effect.gen(function*() {
          const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
          const { name, facts } = yield* l1.fixtures.byId("migration.sub.discovered")
          yield* bigname.waitForIndexed()

          const status = yield* Migration.get({ name }).pipe(Effect.provide(layer))

          assert.strictEqual(status.status, "eligible")
          assert.deepStrictEqual(status.discovered?.subnames, [
            `[${labelhash("unheard").slice(2)}].${name}`,
            String(facts["sub"]),
            String(facts["deep"])
          ])
        }),
      { meta: { cases: ["M22"] } }
    )

    it.effect(
      "lists the record keys a migration copies to its new resolver",
      () =>
        Effect.gen(function*() {
          const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
          const { name } = yield* l1.fixtures.byId("records.btc-taproot")
          yield* bigname.waitForIndexed()

          const status = yield* Migration.get({ name }).pipe(Effect.provide(layer))

          assert.strictEqual(status.resolver.plan, "new")
          assert.deepStrictEqual(status.discovered?.records, { keys: ["addr:0"], skipped: [], complete: true })
          assert.deepStrictEqual(status.discovered?.subnames, [])
        })
    )
  })
})
