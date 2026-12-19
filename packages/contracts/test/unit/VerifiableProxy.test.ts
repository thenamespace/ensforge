import { assert, describe, it } from "@effect/vitest"
import { Deployments, VerifiableProxy } from "@ensforge/contracts"

// ProxyDeployed events of the mainnet factories: the sender, the salt and the proxy they created.
const { hca, verifiableFactories } = Deployments.mainnet.v2

describe("VerifiableProxy", () => {
  it("predicts an account's shared resolver", () => {
    const owner = "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8"

    const salt = VerifiableProxy.ownedResolverSalt(owner)

    assert.strictEqual(
      salt,
      BigInt("86209968965510466779185411028256842772602178783391319874048808697491871912756")
    )
    assert.strictEqual(
      VerifiableProxy.predictAddress({ factory: verifiableFactories.resolvers, deployer: owner, salt }),
      "0x04B48A429040bD220157E7A4b1CB46579A1F4750"
    )
  })

  it("predicts an HCA", () => {
    const salt = VerifiableProxy.hcaDeploymentSalt({
      owner: "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539",
      implementation: hca.standaloneImplementation
    })

    assert.strictEqual(
      salt,
      BigInt("14683247645162872000300594275341055432040194084626922696223166777502362324553")
    )
    assert.strictEqual(
      VerifiableProxy.predictAddress({ factory: verifiableFactories.hcas, deployer: hca.standaloneFactory, salt }),
      "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8"
    )
  })

  it("predicts a user registry", () => {
    const address = VerifiableProxy.predictAddress({
      factory: verifiableFactories.userRegistries,
      deployer: "0xe407B6727B823Eb083Dfc94b6C34327D557d421e",
      salt: BigInt("12585126870435121124944994297847727374853139545952743343569308181987433964471")
    })

    assert.strictEqual(address, "0x445Ff978FF235369D343d5dDa06859179F9C408c")
  })
})
