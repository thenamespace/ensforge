import { assert } from "@effect/vitest"
import { Abis, Deployments } from "@ensforge/contracts"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { keccak256, labelhash, namehash, toHex, zeroAddress } from "viem"
import { privateKeyToAddress } from "viem/accounts"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { Mainnet } from "../../devnet/index.ts"
import { dnsTlds } from "../../devnet/modules/ensV1/dns.ts"
import { deploymentRoles } from "../../devnet/modules/ensV2/roles.ts"

DevnetTest.layer(Mainnet)("Mainnet devnet", (it) => {
  it.effect("hands ENSv2 from its deployer to the owner and the name owner, as mainnet's launch did", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const v2 = l1.ensV2
      const deployer = privateKeyToAddress(keccak256(toHex("devnet/deployer/ensV2")))

      const roles = yield* Effect.promise(() =>
        Promise.all(
          [v2.rootRegistry, v2.ethRegistry].flatMap((registry) =>
            [accounts.owner.address, deployer, v2.batchRegistrar.address, v2.rootBatchRegistrar.address].map(
              (account) => registry.read.roles([0n, account])
            )
          )
        )
      )
      const rootNames = yield* Effect.promise(() =>
        Promise.all(["eth", "reverse"].map((label) => v2.rootRegistry.read.findOwner([label])))
      )
      const batchOwners = yield* Effect.promise(() =>
        Promise.all([v2.batchRegistrar.read.owner(), v2.rootBatchRegistrar.read.owner()])
      )

      assert.deepStrictEqual(roles, [deploymentRoles.ownerRoot, 0n, 0n, 0n, deploymentRoles.ownerRoot, 0n, 0n, 0n])
      assert.deepStrictEqual(rootNames, [accounts.nameOwner.address, accounts.nameOwner.address])
      assert.deepStrictEqual(batchOwners, [zeroAddress, zeroAddress])
    }))

  it.effect("stops ENSv1 registering `.eth` names and resolves them through ENSv2", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const { ensV1: v1, ensV2: v2 } = l1

      const controllers = yield* Effect.promise(() =>
        Promise.all(
          [
            v1.legacyEthRegistrarController,
            v1.ethRegistrarController,
            v1.wrappedEthRegistrarController,
            v1.nameWrapper,
            v2.graveyard,
            v2.ethRenewerV1
          ].map((controller) => v1.baseRegistrar.read.controllers([controller.address]))
        )
      )
      const state = yield* Effect.promise(() =>
        Promise.all([
          v1.baseRegistrar.read.owner(),
          v1.nameWrapper.read.owner(),
          v1.root.read.locked([labelhash("eth")]),
          v1.registry.read.resolver([namehash("eth")])
        ])
      )

      assert.deepStrictEqual(controllers, [false, false, false, false, true, true])
      assert.deepStrictEqual(state, [v2.ethRenewerV1.address, zeroAddress, true, v2.ensV2Resolver.address])
    }))

  it.effect("reserves the DNS TLDs on the root registry with the current TLD resolver", () =>
    Effect.gen(function*() {
      const v2 = (yield* Devnet.chain(Mainnet, "l1")).ensV2

      const resolvers = yield* Effect.promise(() =>
        Promise.all(dnsTlds.map((label) => v2.rootRegistry.read.getResolver([label])))
      )
      const owners = yield* Effect.promise(() =>
        Promise.all(dnsTlds.map((label) => v2.rootRegistry.read.findOwner([label])))
      )

      assert.deepStrictEqual(resolvers, dnsTlds.map(() => v2.dnsTldResolver.address))
      assert.deepStrictEqual(owners, dnsTlds.map(() => zeroAddress))
    }))

  it.effect("describes the chain as a complete deployment profile", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const deployment = toDeployment(l1)
      const factories = deployment.v2!.verifiableFactories

      const proxyLogic = yield* Effect.forEach([factories.resolvers, factories.userRegistries], (factory) =>
        l1.use((client) =>
          client.readContract({ address: factory.address, abi: Abis.v2.verifiableFactory, functionName: "proxyLogic" })
        ))

      assert.deepStrictEqual(Deployments.issues(deployment), [])
      assert.strictEqual(deployment.v1!.status, "legacy")
      assert.deepStrictEqual(proxyLogic, [factories.resolvers.proxyLogic, factories.userRegistries.proxyLogic])
    }))
})
