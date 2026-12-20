import { assert, describe, it } from "@effect/vitest"
import type * as IndexerModel from "@ensforge/sdk/IndexerModel"

import { maxLagBlocks, staleness } from "../../networkWatch/canaries.ts"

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
