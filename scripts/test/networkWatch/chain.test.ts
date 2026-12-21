import { assert, describe, it } from "@effect/vitest"
import { Deployments } from "@ensforge/contracts"
import * as ChainError from "@ensforge/sdk/ChainError"
import { HttpRequestError } from "viem"

import { failureMessage, namespaceAddresses, profileAddresses } from "../../networkWatch/chain.ts"

describe("profileAddresses", () => {
  it("lists every ENSv1 and ENSv2 address with its path, without provenance or the zero address", () => {
    const located = profileAddresses({
      name: "devnet",
      chainId: 31337,
      v1: {
        ...Deployments.mainnet.v1,
        contracts: { ...Deployments.mainnet.v1.contracts, bulkRenewal: "0x0000000000000000000000000000000000000000" }
      }
    })

    const labels = located.map(({ label }) => label)
    assert.include(labels, "v1.contracts.registry")
    assert.notInclude(labels, "v1.contracts.bulkRenewal")
    assert.isFalse(labels.some((label) => label.includes("provenance")))
    assert.isTrue(located.every(({ chainId }) => chainId === 31337))
  })
})

describe("namespaceAddresses", () => {
  it("puts L1 resolvers on Ethereum and L2 contracts on their chains", () => {
    const located = namespaceAddresses("mainnet")

    const basenames = located.filter(({ label }) => label.startsWith("base.eth."))
    assert.deepStrictEqual(
      basenames.map(({ chainId, label }) => [label, chainId]),
      [
        ["base.eth.l1Resolver", 1],
        ["base.eth.registry", 8453],
        ["base.eth.baseRegistrar", 8453],
        ["base.eth.resolver", 8453],
        ["base.eth.legacyResolver", 8453]
      ]
    )
  })
})

describe("failureMessage", () => {
  it("keeps the short message and the status, never the URL", () => {
    const error = new HttpRequestError({ url: "https://rpc.example/secret-key", status: 429, body: {} })

    const message = failureMessage(error)

    assert.strictEqual(message, "HTTP request failed. (HTTP 429)")
  })

  it("keeps an ensforge error's code and short message, never the URL", () => {
    const error = new ChainError.ChainError({
      reason: new ChainError.RpcRequestFailed({ url: "https://rpc.example/secret-key", status: 503 })
    })

    const message = failureMessage(error)

    assert.strictEqual(message, "RPC_REQUEST_FAILED: The RPC request failed")
  })
})
