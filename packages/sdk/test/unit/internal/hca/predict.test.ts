import { assert, describe, it } from "@effect/vitest"
import { Deployments, VerifiableProxy } from "@ensforge/contracts"
import { Ensforge as Client } from "@ensforge/sdk"
import { Ensforge, Hca } from "@ensforge/sdk/effect"
import { isSignerHca, predictAddress } from "@ensforge/sdk/internal/hca/account"
import { requireHca } from "@ensforge/sdk/internal/hca/deployment"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { mainnet } from "viem/chains"

const owner = "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539"
// The HCA the ENS app shows for `owner` on mainnet: the proxy StandaloneHCAFactory deploys through 0x77510ba1….
const mainnetHca = "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8"

describe("HCA prediction", () => {
  it.effect("predicts an owner's mainnet HCA through the HCA factory's own VerifiableFactory (D4)", () =>
    Effect.gen(function*() {
      const contracts = Result.getOrThrow(requireHca(Client.make({ chain: mainnet }), mainnet.id))
      const { v2 } = Deployments.mainnet
      const throughRegistryFactory = VerifiableProxy.predictAddress({
        factory: v2.verifiableFactories.userRegistries,
        deployer: v2.hca.standaloneFactory,
        salt: VerifiableProxy.hcaDeploymentSalt({ owner, implementation: v2.hca.standaloneImplementation })
      })

      const predicted = yield* Hca.predictAddress({ owner }).pipe(
        Effect.provide(Ensforge.layer({ chain: mainnet }))
      )

      assert.strictEqual(contracts.proxyFactory.address, "0x77510ba162dfeA3d8989E3f0928a691B345730D2")
      assert.strictEqual(predicted, mainnetHca)
      assert.strictEqual(predictAddress(contracts, owner), mainnetHca)
      assert.notStrictEqual(throughRegistryFactory, mainnetHca)
      assert.isTrue(isSignerHca(contracts, owner, mainnetHca))
      assert.isFalse(isSignerHca(contracts, mainnetHca, mainnetHca))
    }))

  it.effect("fails with HcaUnavailable on a deployment without HCA contracts", () =>
    Effect.gen(function*() {
      const { hca: _, ...v2 } = Deployments.mainnet.v2
      const deployment = { ...Deployments.mainnet, v2 }

      const error = yield* Effect.flip(
        Hca.predictAddress({ owner }).pipe(
          Effect.provide(Ensforge.layer({ chain: mainnet, deployment }))
        )
      )

      assert.strictEqual(error._tag, "HcaError")
      assert.deepInclude(error.reason, { _tag: "HcaUnavailable", chainId: 1 })
      assert.strictEqual(error.code, "HCA_UNAVAILABLE")
    }))
})
