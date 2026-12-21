import { assert } from "@effect/vitest"
import { Ensforge, PrimaryName } from "@ensforge/sdk/effect"
import { DevnetClient } from "@ensforge/testing"
import { V1Live } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { http } from "viem"

// Before the ENSv2 launch, ENSv1's Universal Resolver reads primary names and checks them against ENSv1.
DevnetTest.layer(V1Live)("PrimaryName reads before the ENSv2 launch", (it) => {
  it.effect(
    "reads verified primary names from every reverse namespace and registrar generation",
    () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(V1Live, "l1")
        const layer = Ensforge.layer({
          chain: l1.chain,
          transports: { [l1.chainId]: http(l1.rpcUrl) },
          deployment: DevnetClient.deployment(l1),
          publicRpc: false
        })
        const ids = [
          "primary.addr-reverse",
          "primary.default-reverse",
          "primary.both",
          "primary.contract",
          "primary.reverse-2017",
          "primary.reverse-2020"
        ]
        const fixtures = yield* Effect.forEach(ids, l1.fixtures.byId)

        const names = yield* Effect.forEach(
          fixtures,
          (fixture) => PrimaryName.get({ address: factAddress(fixture.facts, "address"), strict: true })
        ).pipe(Effect.provide(layer))

        assert.deepStrictEqual(names, [
          "rev-alice.eth",
          "rev-bob.eth",
          "rev-carol.eth",
          "rev-contract.eth",
          "rev-2017.eth",
          "rev-2020.eth"
        ])
      }),
    { meta: { cases: ["P01", "P05"] } }
  )
})
