import { assert } from "@effect/vitest"
import { Permission } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Indexed } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { getAddress } from "viem"

import { indexedSigner } from "./bigname.test-utils.ts"
import { Bigname } from "./Bigname.ts"

DevnetTest.layer(Indexed)("Permission.explain against bigname", (it) => {
  it.layer(Bigname.layer, { timeout: "45 minutes" })((it) => {
    it.effect(
      "lists a role holder only the indexer names, checked on chain",
      () =>
        Effect.gen(function*() {
          const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
          const { name } = yield* l1.fixtures.byId("v2.roles")
          const carol = getAddress(Accounts.carol.address)

          const explanation = yield* Effect.gen(function*() {
            yield* bigname.waitForIndexed()

            return yield* Permission.explain({ name })
          }).pipe(Effect.provide(layer))
          const setResolver = explanation.actions.find((entry) => entry.action === "setResolver")
          const unregister = explanation.actions.find((entry) => entry.action === "unregister")
          const holder = setResolver?.holders.find((entry) => entry.address === carol)

          assert.strictEqual(explanation.holdersFrom, "indexer")
          assert.deepInclude(holder, { via: "roles", reason: "holds setResolver on the name's token" })
          assert.isNotNull(holder?.resource)
          assert.notInclude(unregister?.holders.map((entry) => entry.address) ?? [], carol)
        }),
      { meta: { cases: ["A12", "M:D7"] } }
    )
  })
})
