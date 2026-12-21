import { assert } from "@effect/vitest"
import { Migration, Records, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Indexed } from "@ensforge/testing/EnsDevnet"
import { manyRecords } from "@ensforge/testing/internal/fixtures/migrationRecords"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { indexedSigner } from "./bigname.test-utils.ts"
import { Bigname } from "./Bigname.ts"

const stepBudget = 15_000_000n

// Every record `migration.records.many` holds, as `Records.get` reads it.
const selection = {
  texts: Object.keys(manyRecords.texts),
  addresses: ["eth", "btc"],
  contentHash: true,
  abi: true,
  nameRecord: true
} as const

// A migration copies the records bigname lists for a name, read from its ENSv1 resolver. Indexers cannot follow
// `evm_revert`, so the test migrates a name no other test touches.
DevnetTest.layer(Indexed)("Migration.migrate copies records bigname lists", (it) => {
  it.layer(Bigname.layer, { timeout: "45 minutes" })((it) => {
    it.effect(
      "copies 50 records over gas-packed steps byte for byte, and fails closed on a key it cannot copy",
      () =>
        Effect.gen(function*() {
          const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
          const { name } = yield* l1.fixtures.byId("migration.records.many")
          yield* bigname.waitForIndexed()
          const before = yield* Records.get({ name, ...selection }).pipe(Effect.provide(layer))

          const refused = yield* Effect.flip(Write.prepare(Migration.migrate({ names: name })))
            .pipe(Effect.provide(layer))
          const result = yield* Write.send(Migration.migrate({ names: name, allowIncompleteRecords: true }))
            .pipe(Effect.provide(layer))
          const after = yield* Records.get({ name, ...selection }).pipe(Effect.provide(layer))

          // bigname lists neither the public key nor the ABI and `name` records: the copy reads them on-chain.
          assert.deepStrictEqual(
            refused._tag === "MigrationError" && refused.reason._tag === "RecordsUnknown" && refused.reason.keys,
            ["pubkey"]
          )
          const ids = result.plan.steps.map((step) => step.id)
          assert.deepStrictEqual(ids.slice(0, 1), ["setup"])
          assert.include(ids, "records-2")
          assert.strictEqual(ids.at(-1), "migrate")
          assert.isTrue(result.plan.steps.every((step) => (step.gas ?? 0n) <= stepBudget))
          assert.include(result.plan.warnings.map((warning) => warning.code), "RECORDS_NOT_COPIED")
          assert.notStrictEqual(after.resolver, before.resolver)
          assert.deepStrictEqual({ ...after, resolver: null }, { ...before, resolver: null })
          assert.deepStrictEqual(after.texts, manyRecords.texts)
          assert.strictEqual(after.abi?.data, manyRecords.abis[0][1])
          assert.strictEqual(after.nameRecord, manyRecords.name)
        }),
      { meta: { cases: ["M12"] } }
    )
  })
})
