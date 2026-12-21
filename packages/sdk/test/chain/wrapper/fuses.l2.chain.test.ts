import { assert } from "@effect/vitest"
import { Wrapper } from "@ensforge/sdk/effect"
import { L2 } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { l2Client } from "../reads/reads.test-utils.ts"

DevnetTest.layer(L2)("Wrapper.getFuses on Linea names", (it) => {
  it.effect(
    "reads the fuses a Linea name burned from Linea Names' NameWrapper, on Linea",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* l2Client()
        const fixture = yield* l2.linea.l2Fixtures.byId("namespaces.linea.locked")

        const data = yield* Wrapper.getFuses({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.strictEqual(data?.chainId, l2.linea.chainId)
        assert.isTrue(data !== null && Wrapper.hasFuse(data.fuses, ["cannotUnwrap", "cannotSetResolver"]))
      }),
    { meta: { cases: ["N23"] } }
  )
})
