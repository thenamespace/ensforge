import { assert } from "@effect/vitest"
import { Resolver } from "@ensforge/sdk/effect"
import { L2 } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { l2Client } from "./reads.test-utils.ts"

DevnetTest.layer(L2)("Resolver reads of L2 names", (it) => {
  it.effect(
    "describes a Basename's resolver on Base, where its owner writes its records",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* l2Client()
        const fixture = yield* l2.base.l2Fixtures.byId("namespaces.basenames.active")

        const info = yield* Resolver.get({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.strictEqual(info?.address, factAddress(fixture.facts, "resolver"))
        assert.strictEqual(info?.chainId, l2.base.chainId)
        assert.strictEqual(info?.authorization, "owner")
        assert.isFalse(info?.inherited)
        assert.isTrue(info?.profiles.text)
      }),
    { meta: { cases: ["N01"] } }
  )
})
