import { assert, describe, it } from "@effect/vitest"
import type { Plan } from "@ensforge/sdk"
import { spending } from "@ensforge/sdk/internal/hca/funding"
import type { Address } from "viem"

const hca: Address = "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8"
const owner: Address = "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539"
const usdc: Address = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
const dai: Address = "0x6B175474E89094C44Da98b954EedeAC495271d0F"

const plan = (requirements: ReadonlyArray<Plan.Requirement>): Plan.Plan => ({
  id: "plan",
  operation: "Test",
  chainId: 1,
  steps: [],
  calls: [],
  requirements,
  warnings: [],
  deploys: []
})
const fee = (token: Plan.Fee["token"], amount: bigint, maximum: bigint, sponsored = false): Plan.Fee => ({
  kind: "execution",
  token,
  amount,
  maximum,
  sponsored
})

describe("HCA funding", () => {
  it("adds up what the HCA spends per token: its balance requirements and each fee with a 5% margin", () => {
    const totals = spending(
      plan([
        { kind: "balance", amount: 100n, token: usdc, account: hca },
        { kind: "balance", amount: 7n, token: usdc.toLowerCase() as Address, account: hca },
        { kind: "balance", amount: 50n, token: dai, account: owner },
        { kind: "balance", amount: 9n, account: hca },
        { kind: "approval", token: dai, spender: hca, amount: 1n }
      ]),
      hca,
      [fee(usdc, 200n, 0n), fee(dai, 1_000n, 0n)]
    )

    assert.deepStrictEqual(totals, [[usdc, 317n], [dai, 1_050n]])
  })

  it("caps a fee's budget at its maximum, and counts nothing for sponsored, native or free fees", () => {
    const totals = spending(plan([]), hca, [
      fee(usdc, 1_000n, 1_020n),
      fee(dai, 1_000n, 0n, true),
      fee("native", 1_000n, 0n),
      fee(dai, 0n, 0n)
    ])

    assert.deepStrictEqual(totals, [[usdc, 1_020n]])
  })
})
