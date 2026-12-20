import { assert } from "@effect/vitest"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Migration, Name, Subname, Write } from "@ensforge/sdk/effect"
import { ChainClock, Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { http } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { Sepolia } from "../../devnet/index.ts"

// The Sepolia devnet runs contracts-v2 v2.0.2's WrapperRegistry (`b3f3a9c`), which counts an abandoned emancipated
// child as migratable until its NameWrapper expiry.
DevnetTest.layer(Sepolia)("Migration.migrate subnames under a v2.0.2 WrapperRegistry", (it) => {
  it.effect(
    "leaves an abandoned emancipated child behind, which can be created once its NameWrapper expiry passed",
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
        const { facts, name } = yield* l1.fixtures.byId("migration.sub.abandoned")
        const child = String(facts["child"])
        const create = Subname.create({ name: child, owner: accounts.carol.address, resolver: null })

        const { plan, value } = yield* Write.send(
          Migration.migrate({ names: { name, subnames: ["gone"] }, resolver: "keep", allowLeavingSubnames: true })
        ).pipe(Effect.provide(layer))
        const refused = yield* Effect.flip(Write.prepare(create)).pipe(Effect.provide(layer))
        // The fixture's NameWrapper expiry is 60 days after the build's clock jump.
        yield* ChainClock.advance(Sepolia, "61 days")
        yield* Write.send(create).pipe(Effect.provide(layer))
        const created = yield* Name.get({ name: child }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(value.leftBehind.map((each) => each.name), [child])
        assert.include(value.leftBehind[0]?.reason, "keeps PARENT_CANNOT_CONTROL until")
        assert.notInclude(plan.steps.map((step) => step.id), "wrapped-subnames")
        assert.strictEqual(refused.reason._tag, "NameRequiresMigration")
        assert.deepInclude(created, { kind: "v2-native", owner: accounts.carol.address })
      }),
    { meta: { cases: ["O29"] } }
  )
})
