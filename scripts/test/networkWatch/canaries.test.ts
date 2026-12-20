import { assert, describe, it } from "@effect/vitest"
import type * as IndexerModel from "@ensforge/sdk/IndexerModel"

import { indexerDifference, maxLagBlocks, staleness } from "../../networkWatch/canaries.ts"

const status = (chain: Partial<IndexerModel.ChainStatus>): IndexerModel.IndexerStatus => ({
  status: "ready",
  indexer: "bigname",
  chains: {
    1: {
      status: "ready",
      indexed: 100n,
      latest: 100n,
      safe: null,
      finalized: null,
      lagBlocks: 0,
      lagSeconds: 0,
      ...chain
    }
  }
})

describe("staleness", () => {
  it("accepts a chain that lags up to the threshold", () => {
    assert.isUndefined(staleness(status({ lagBlocks: maxLagBlocks }), 1))
    assert.isUndefined(staleness(status({ lagBlocks: null }), 1))
  })

  it("reports a chain past the threshold, a stale chain and a missing chain", () => {
    assert.strictEqual(staleness(status({ lagBlocks: maxLagBlocks + 1 }), 1), "lags 301 blocks, more than 300")
    assert.strictEqual(staleness(status({ status: "stale" }), 1), "reports itself stale")
    assert.strictEqual(staleness(status({}), 11155111), "reports no status for chain 11155111")
  })
})

describe("indexerDifference", () => {
  const owner = "0x00000000000000000000000000000000000A11CE"
  const v1Resolver = "0x0000000000000000000000000000000000000001"
  const v2Resolver = "0x0000000000000000000000000000000000000002"
  // Addresses compare by value, not by checksum.
  const lowercaseOwner = "0x00000000000000000000000000000000000a11ce"
  const indexed = (fields: Partial<IndexerModel.IndexedNameDetail>) =>
    ({ authority: "ensV2", owner, resolver: null, ensV1: null, ...fields }) as IndexerModel.IndexedNameDetail

  it.each(
    [
      ["an ENSv2 name that agrees", indexed({ resolver: { chainId: 1, address: v2Resolver } }), v2Resolver, undefined],
      // An ENSv1 name's top-level resolver is its ENSv2 reservation's (KL-58).
      [
        "an ENSv1 name, by its ENSv1 resolver",
        indexed({
          authority: "ensV1",
          resolver: { chainId: 1, address: v2Resolver },
          ensV1: {
            resolver: { chainId: 1, address: v1Resolver },
            expiresAt: null,
            wrapperState: null,
            wrapperExpiresAt: null,
            wrapperFuses: null
          }
        }),
        v1Resolver,
        undefined
      ],
      ["another resolver", indexed({}), v2Resolver, `resolver null, chain ${v2Resolver}`]
    ] as const
  )("compares %s", (_, name, resolver, expected) => {
    assert.strictEqual(
      indexerDifference(name, { owner: lowercaseOwner, resolver, status: "registered" }),
      expected
    )
  })

  it("reports a registered name the indexer does not know, and accepts an available one", () => {
    assert.strictEqual(
      indexerDifference(null, { owner, resolver: null, status: "registered" }),
      "is not indexed, the chain says registered"
    )
    assert.isUndefined(indexerDifference(null, { owner: null, resolver: null, status: "available" }))
  })
})
