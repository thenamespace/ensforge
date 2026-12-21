import { assert } from "@effect/vitest"
import { Migration, Name, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Indexed } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { labelhash } from "viem"

import { indexedSigner } from "./bigname.test-utils.ts"
import { Bigname } from "./Bigname.ts"

// A migration recreates the subnames bigname finds, and leaves behind those it knows only by their labelhash.
DevnetTest.layer(Indexed)("Migration.migrate subnames found through bigname", (it) => {
  it.layer(Bigname.layer, { timeout: "45 minutes" })((it) => {
    it.effect(
      "leaves an unknown-label leaf behind with a reason, and recreates the subnames it can",
      () =>
        Effect.gen(function*() {
          const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
          const { name: parent, facts } = yield* l1.fixtures.byId("migration.sub.hidden")
          const sub = String(facts["sub"])
          const unknown = `[${labelhash("unheard").slice(2)}].${parent}`
          yield* bigname.waitForIndexed()

          const refused = yield* Effect.flip(Write.prepare(Migration.migrate({ names: parent, resolver: "keep" })))
            .pipe(Effect.provide(layer))
          const { value } = yield* Write.send(
            Migration.migrate({ names: parent, resolver: "keep", allowLeavingSubnames: true })
          ).pipe(Effect.provide(layer))
          const recreated = yield* Name.get({ name: sub }).pipe(Effect.provide(layer))

          assert.strictEqual(refused.code, "NOT_ELIGIBLE")
          assert.deepStrictEqual(value.leftBehind, [{
            name: unknown,
            reason: "only its labelhash is known, and ENSv2 needs its label"
          }])
          assert.strictEqual(recreated.kind, "v2-native")
        }),
      { meta: { cases: ["M15"] } }
    )
  })
})
