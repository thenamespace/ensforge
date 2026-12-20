import { assert } from "@effect/vitest"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Name, Wrapper, Write } from "@ensforge/sdk/effect"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { http } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { V1Live } from "../../devnet/index.ts"

// Before the ENSv2 launch a lapsed wrapped `.eth` name can be registered again on the registrar directly.
DevnetTest.layer(V1Live)("Name reads before the ENSv2 launch", (it) => {
  it.effect(
    "ignores the stale NameWrapper data of a wrapped name registered again on the registrar",
    () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(V1Live, "l1")
        const layer = Ensforge.layer({
          chain: l1.chain,
          transports: { [l1.chainId]: http(l1.rpcUrl) },
          deployment: toDeployment(l1),
          // The NameWrapper still names alice as the token's holder.
          account: accounts.alice,
          storage: Plan.memoryStorage(),
          publicRpc: false
        })
        const { name } = yield* l1.fixtures.byId("v1.wrapped.implicit-unwrap")

        const state = yield* Name.get({ name }).pipe(Effect.provide(layer))
        const fuses = yield* Wrapper.getFuses({ name }).pipe(Effect.provide(layer))
        const burn = yield* Effect.flip(Write.prepare(Wrapper.setFuses({ name, fuses: ["cannotUnwrap"] }))).pipe(
          Effect.provide(layer)
        )

        assert.deepInclude(state, {
          kind: "v1-unwrapped",
          wrapped: false,
          owner: accounts.bob.address,
          registrant: accounts.bob.address
        })
        assert.isNull(fuses)
        assert.deepInclude(burn, { _tag: "NameError" })
        assert.strictEqual(burn.reason._tag, "NameNotWrapped")
      }),
    { meta: { cases: ["O06"] } }
  )
})
