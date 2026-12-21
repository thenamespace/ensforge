import { assert } from "@effect/vitest"
import { Abis, Deployments } from "@ensforge/contracts"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { moduleDeployer } from "@ensforge/testing/internal/deployer"
import { dnsTlds } from "@ensforge/testing/internal/modules/ensV1/dns"
import { deploymentRoles } from "@ensforge/testing/internal/modules/ensV2/roles"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { labelhash, namehash, zeroAddress } from "viem"

DevnetTest.layer(Mainnet)("Mainnet devnet", (it) => {
  it.effect("hands ENSv2 from its deployer to the owner and the name owner, as mainnet's launch did", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const v2 = l1.ensV2
      const deployer = moduleDeployer("ensV2").address

      const roles = yield* l1.use(() =>
        Promise.all(
          [v2.rootRegistry, v2.ethRegistry].flatMap((registry) =>
            [Accounts.owner.address, deployer, v2.batchRegistrar.address, v2.rootBatchRegistrar.address].map(
              (account) => registry.read.roles([0n, account])
            )
          )
        )
      )
      const rootNames = yield* l1.use(() =>
        Promise.all(["eth", "reverse"].map((label) => v2.rootRegistry.read.findOwner([label])))
      )
      const batchOwners = yield* l1.use(() =>
        Promise.all([v2.batchRegistrar.read.owner(), v2.rootBatchRegistrar.read.owner()])
      )

      assert.deepStrictEqual(roles, [deploymentRoles.ownerRoot, 0n, 0n, 0n, deploymentRoles.ownerRoot, 0n, 0n, 0n])
      assert.deepStrictEqual(rootNames, [Accounts.nameOwner.address, Accounts.nameOwner.address])
      assert.deepStrictEqual(batchOwners, [zeroAddress, zeroAddress])
    }))

  it.effect("stops ENSv1 registering `.eth` names and resolves them through ENSv2", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const { ensV1: v1, ensV2: v2 } = l1

      const controllers = yield* l1.use(() =>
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
      const state = yield* l1.use(() =>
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
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const v2 = l1.ensV2
      // A fixture syncs one TLD through the TemporaryDNSRegistrar.
      const synced = yield* l1.fixtures.byId("dns.synced-tld")
      const reserved = dnsTlds.filter((label) => label !== synced.name)

      const resolvers = yield* l1.use(() =>
        Promise.all(reserved.map((label) => v2.rootRegistry.read.getResolver([label])))
      )
      const owners = yield* l1.use(() => Promise.all(reserved.map((label) => v2.rootRegistry.read.findOwner([label]))))

      assert.strictEqual(reserved.length, dnsTlds.length - 1)
      assert.deepStrictEqual(resolvers, reserved.map(() => v2.dnsTldResolver.address))
      assert.deepStrictEqual(owners, reserved.map(() => zeroAddress))
    }))

  it.effect("describes the chain as a complete deployment profile", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const deployment = DevnetClient.deployment(l1)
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
