import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Name, Subname, Write } from "@ensforge/sdk/effect"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, getAddress, http, maxUint64, zeroAddress } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { Sepolia } from "../../devnet/index.ts"

// The Sepolia devnet runs contracts-v2 v2.0.2's WrapperRegistry (`b3f3a9c`), which mainnet's predates.
DevnetTest.layer(Sepolia)("Subname.create under a v2.0.2 WrapperRegistry", (it) => {
  it.effect(
    "refuses an abandoned emancipated subname until its NameWrapper expiry, as the WrapperRegistry does",
    () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Sepolia, "l1")
        const layer = Ensforge.layer({
          chain: l1.chain,
          transports: { [l1.chainId]: http(l1.rpcUrl) },
          deployment: toDeployment(l1),
          account: accounts.alice,
          storage: Plan.memoryStorage(),
          publicRpc: false
        })
        const { facts } = yield* l1.fixtures.byId("subname.abandoned")
        const name = String(facts["child"])
        const { subregistry } = yield* Name.get({ name: String(facts["name"]) }).pipe(Effect.provide(layer))

        const before = yield* Name.get({ name }).pipe(Effect.provide(layer))
        const refused = yield* Effect.flip(
          Write.prepare(Subname.create({ name, owner: accounts.carol.address, resolver: null }))
        ).pipe(Effect.provide(layer))
        const reverted = yield* Effect.flip(
          Write.send(Write.fromCalls({
            operation: "Test.register",
            calls: [{
              to: getAddress(subregistry ?? zeroAddress),
              data: encodeFunctionData({
                abi: Abis.v2.userRegistry,
                functionName: "register",
                args: ["abandoned", accounts.carol.address, zeroAddress, zeroAddress, 0n, maxUint64]
              })
            }]
          }))
        ).pipe(Effect.provide(layer))

        assert.isFalse(before.available)
        assert.strictEqual(refused.reason._tag, "NameRequiresMigration")
        assert.strictEqual(reverted.reason._tag, "NameRequiresMigration")
      }),
    { meta: { cases: ["O29"] } }
  )
})
