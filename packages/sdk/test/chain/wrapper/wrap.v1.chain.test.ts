import { assert } from "@effect/vitest"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Wrapper, Write } from "@ensforge/sdk/effect"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { http } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { V1Live } from "../../devnet/index.ts"

// Before the ENSv2 launch an expired `.eth` name can be registered again, over its stale NameWrapper data.
DevnetTest.layer(V1Live)("Wrapper.wrap before the ENSv2 launch", (it) => {
  it.effect(
    "wraps a name registered again over an expired wrapped one with a new set of fuses",
    () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(V1Live, "l1")
        const layer = Ensforge.layer({
          chain: l1.chain,
          transports: { [l1.chainId]: http(l1.rpcUrl) },
          deployment: toDeployment(l1),
          account: accounts.bob,
          storage: Plan.memoryStorage(),
          publicRpc: false
        })
        const { name } = yield* l1.fixtures.byId("wrapper.rewrap")

        yield* Write.send(Wrapper.wrap({ name, fuses: ["cannotUnwrap"] })).pipe(Effect.provide(layer))
        const data = yield* Wrapper.getFuses({ name }).pipe(Effect.provide(layer))

        assert.strictEqual(data?.owner, accounts.bob.address)
        assert.deepStrictEqual(data?.burned, ["cannotUnwrap", "parentCannotControl", "isDotEth"])
      }),
    { meta: { cases: ["W21"] } }
  )
})
