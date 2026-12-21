import { assert, describe, it } from "@effect/vitest"
import { HcaExecutor } from "@ensforge/sdk"
import { bundlerOptions } from "@ensforge/sdk/internal/hca/executors/pimlico"

describe("HcaExecutor.pimlico", () => {
  it("sends to Pimlico's endpoint of the chain, with Pimlico's gas prices, unsponsored by default", () => {
    const options = bundlerOptions({ apiKey: "pim_key&x" }, 11155111)

    assert.deepStrictEqual(options, {
      id: "pimlico",
      url: "https://api.pimlico.io/v2/11155111/rpc?apikey=pim_key%26x",
      gasPrice: "pimlico"
    })
    assert.isFalse(HcaExecutor.pimlico({ apiKey: "pim_key" }).capabilities.sponsorship)
  })

  it("sponsors through the same endpoint, under a policy when given", () => {
    const options = bundlerOptions({ apiKey: "k", sponsor: true, sponsorshipPolicyId: "sp_1" }, 1)

    assert.strictEqual(options.paymaster, options.url)
    assert.deepStrictEqual(options.paymasterContext, { sponsorshipPolicyId: "sp_1" })
    assert.deepStrictEqual(HcaExecutor.pimlico({ apiKey: "k", sponsor: true }).capabilities, {
      sessions: false,
      sponsorship: true,
      deploys: true
    })
  })
})
