import { assert } from "@effect/vitest"
import { Abis, Deployments } from "@ensforge/contracts"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { labelhash } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { Sepolia } from "../../devnet/index.ts"
import { deploymentRoles } from "../../devnet/modules/ensV2/roles.ts"

DevnetTest.layer(Sepolia)("Sepolia devnet", (it) => {
  it.effect("launches ENSv2 as Sepolia did, keeping the NameWrapper's owner and an unlocked `eth`", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Sepolia, "l1")
      const { ensV1: v1, ensV2: v2 } = l1

      const controllers = yield* Effect.promise(() =>
        Promise.all(
          [v1.ethRegistrarController, v1.nameWrapper, v2.graveyard, v2.ethRenewerV1].map((controller) =>
            v1.baseRegistrar.read.controllers([controller.address])
          )
        )
      )
      const state = yield* Effect.promise(() =>
        Promise.all([
          v1.baseRegistrar.read.owner(),
          v1.nameWrapper.read.owner(),
          v1.root.read.locked([labelhash("eth")]),
          v2.rootRegistry.read.roles([0n, accounts.owner.address]),
          v2.batchRegistrar.read.owner(),
          v2.rootBatchRegistrar.read.owner()
        ])
      )

      assert.deepStrictEqual(controllers, [false, false, true, true])
      assert.deepStrictEqual(state, [
        v2.ethRenewerV1.address,
        accounts.owner.address,
        false,
        deploymentRoles.ownerRoot | deploymentRoles.sepoliaUpgrade,
        accounts.owner.address,
        accounts.owner.address
      ])
    }))

  it.effect("describes the chain with Sepolia's capabilities and its one VerifiableFactory", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Sepolia, "l1")
      const deployment = toDeployment(l1)
      const factories = deployment.v2!.verifiableFactories

      const proxyLogic = yield* l1.use((client) =>
        client.readContract({
          address: factories.resolvers.address,
          abi: Abis.v2.verifiableFactory,
          functionName: "proxyLogic"
        })
      )

      assert.deepStrictEqual(Deployments.issues(deployment), [])
      assert.deepStrictEqual(deployment.v2!.capabilities, Deployments.sepolia.v2.capabilities)
      assert.deepStrictEqual(factories.userRegistries, factories.resolvers)
      assert.strictEqual(proxyLogic, factories.resolvers.proxyLogic)
    }))
})
