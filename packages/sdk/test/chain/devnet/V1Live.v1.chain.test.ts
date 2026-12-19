import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { namehash, zeroHash } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { V1Live } from "../../devnet/index.ts"

DevnetTest.layer(V1Live)("V1Live devnet", (it) => {
  it.effect("hands every ENSv1 contract and root name to the DAO stand-in, as mainnet's deploy did", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(V1Live, "l1")
      const v1 = l1.ensV1

      const owned = [
        v1.root,
        v1.rootSecurityController,
        v1.reverseRegistrar,
        v1.registrarSecurityController,
        v1.ethResolver,
        v1.nameWrapper,
        v1.wrappedEthRegistrarController,
        v1.defaultReverseRegistrar,
        v1.ethRegistrarController,
        v1.migrationHelper,
        v1.publicSuffixList,
        v1.dnssecOracle
      ]
      const owners = yield* Effect.forEach(
        owned,
        (contract) =>
          l1.use((client) =>
            client.readContract({ address: contract.address, abi: Abis.shared.ownable, functionName: "owner" })
          )
      )
      const nodes = yield* l1.use(() =>
        Promise.all([
          v1.registry.read.owner([zeroHash]),
          v1.registry.read.owner([namehash("eth")]),
          v1.registry.read.owner([namehash("addr.reverse")]),
          v1.registry.read.resolver([namehash("reverse")]),
          v1.baseRegistrar.read.owner()
        ])
      )
      const controllers = yield* l1.use(() =>
        Promise.all([
          ...[
            v1.legacyEthRegistrarController,
            v1.nameWrapper,
            v1.wrappedEthRegistrarController,
            v1.ethRegistrarController
          ]
            .map((controller) => v1.baseRegistrar.read.controllers([controller.address])),
          v1.root.read.controllers([v1.dnsRegistrar.address]),
          v1.root.read.controllers([v1.previousDns!.registrar.address])
        ])
      )

      assert.deepStrictEqual(owners, owned.map(() => accounts.owner.address))
      assert.deepStrictEqual(nodes, [
        v1.root.address,
        v1.baseRegistrar.address,
        v1.reverseRegistrar.address,
        v1.defaultReverseResolver.address,
        v1.registrarSecurityController.address
      ])
      // Every `.eth` controller registers; only the DNS registrar that replaced v1.7.0's claims DNS names.
      assert.deepStrictEqual(controllers, [true, true, true, true, true, false])
    }))

  it.effect("seeds only the fixtures that need no ENSv2", () =>
    Effect.gen(function*() {
      const { fixtures } = yield* Devnet.chain(V1Live, "l1")

      const operator = yield* fixtures.byId("account.v1-operator")
      const hca = yield* Effect.flip(fixtures.byId("account.hca"))

      assert.strictEqual(fixtures.manifest.profile, "v1Live")
      assert.strictEqual(operator.name, "v1-plain.eth")
      assert.strictEqual(hca._tag, "FixtureError")
    }))
})
