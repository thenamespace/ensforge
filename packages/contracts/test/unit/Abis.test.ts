import { assert, describe, it } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { type Abi, decodeErrorResult, encodeErrorResult, encodeFunctionData, namehash } from "viem"
import { formatAbiItem } from "viem/utils"

describe("Abis", () => {
  it("encodes calls with viem", () => {
    const data = encodeFunctionData({
      abi: Abis.v1.ensRegistry,
      functionName: "owner",
      args: [namehash("ens.eth")]
    })

    assert.strictEqual(data.slice(0, 10), "0x02571be3")
  })

  it("holds every error and event of the v1 and v2 ABIs in shared.errors and shared.events", () => {
    // Every ABI of a group, its `interfaces` included.
    const abisOf = (group: object): Array<Abi> =>
      Object.entries(group).flatMap(([key, value]) => key === "interfaces" ? abisOf(value) : [value as Abi])
    const own = [...abisOf(Abis.v1), ...abisOf(Abis.v2)]

    for (const [type, union] of [["error", Abis.shared.errors], ["event", Abis.shared.events]] as const) {
      const inUnion = new Set(union.map((item) => formatAbiItem(item)))
      const missing = own.flatMap((abi) =>
        abi.filter((item) => item.type === type && !inUnion.has(formatAbiItem(item)))
      )

      assert.deepStrictEqual(missing, [], `${type}s missing from the union`)
    }
  })

  it("decodes reverts raised outside the ENS contracts with shared.errors", () => {
    const data = encodeErrorResult({
      abi: Abis.shared.errors,
      errorName: "ERC20InsufficientBalance",
      args: ["0x0000000000000000000000000000000000000001", BigInt(1), BigInt(2)]
    })

    assert.strictEqual(decodeErrorResult({ abi: Abis.shared.errors, data }).errorName, "ERC20InsufficientBalance")
  })
})
