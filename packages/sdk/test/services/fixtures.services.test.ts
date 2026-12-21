import { assert } from "@effect/vitest"
import { Indexer } from "@ensforge/sdk/effect"
import { Indexed } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Str from "effect/String"

import { indexedClient } from "./bigname.test-utils.ts"
import { Bigname } from "./Bigname.ts"
import { nameDifferences, recordDifferences } from "./compare.test-utils.ts"
import * as Known from "./differences.ts"

// Every fixture, read through ensforge from the chain and from bigname, at the block bigname indexed. Where they differ
// by design or by a known bigname behaviour, `differences.ts` says why; that list only shrinks.
DevnetTest.layer(Indexed)("bigname against the chain", (it) => {
  it.layer(Bigname.layer, { timeout: "45 minutes" })((it) => {
    it.effect(
      "indexes every fixture name as the chain holds it",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* indexedClient
          const fixtures = l1.fixtures.where({})

          const found = yield* Effect.forEach(fixtures, (fixture) => nameDifferences(fixture.id, fixture.name), {
            concurrency: 8
          }).pipe(
            Effect.provide(layer)
          )

          assert.isAbove(fixtures.length, 100)
          assert.deepStrictEqual(
            Arr.sort(found.flat(), Str.Order),
            Arr.sort(Object.keys(Known.nameDifferences), Str.Order)
          )
        }),
      { meta: { cases: ["I01", "I19"] } }
    )

    it.effect(
      "serves every fixture's records as its resolver answers them",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* indexedClient
          const fixtures = l1.fixtures.where({})

          const found = yield* Effect.forEach(fixtures, (fixture) => recordDifferences(fixture.id, fixture.name), {
            concurrency: 8
          }).pipe(
            Effect.provide(layer)
          )
          const compared = Arr.filter(found, (differences) => differences !== null)

          // Fixtures with records exist on every profile; an empty comparison would prove nothing.
          assert.isAbove(compared.length, 10)
          assert.deepStrictEqual(
            Arr.sort(compared.flat(), Str.Order),
            Arr.sort(Object.keys(Known.recordDifferences), Str.Order)
          )
        }),
      { meta: { cases: ["I19"] } }
    )

    it.effect(
      "does not follow CCIP-Read when it verifies records on-chain",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* indexedClient
          const fixture = yield* l1.fixtures.byId("resolver.offchain")

          const verified = yield* Indexer.getRecords({ name: fixture.name, keys: ["addr:60"], source: "verified" })
            .pipe(
              Effect.provide(layer)
            )

          // The gateway would answer an address; bigname fails the record without one, so it never asked.
          assert.strictEqual(verified?.origin, "verified")
          assert.strictEqual(verified?.answers["addr:60"]?.status, "failed")
          assert.deepStrictEqual(verified?.addresses, {})
        }),
      { meta: { cases: ["I14"] } }
    )
  })
})
