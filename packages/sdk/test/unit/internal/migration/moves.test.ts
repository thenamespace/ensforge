import { assert, describe, it } from "@effect/vitest"
import * as Abis from "@ensforge/contracts/Abis"
import { maxWrappedPerTransfer } from "@ensforge/sdk/internal/migration/gas"
import { type Move, transferParts } from "@ensforge/sdk/internal/migration/moves"
import * as Arr from "effect/Array"
import { type Address, decodeFunctionData, zeroAddress } from "viem"

const contracts = {
  baseRegistrar: "0x00000000000000000000000000000000000000b1",
  nameWrapper: "0x00000000000000000000000000000000000000b2"
} as const satisfies Record<string, Address>
const alice: Address = "0x00000000000000000000000000000000000a11ce"
const controller: Address = "0x00000000000000000000000000000000000000c1"

const move = (index: number, options: { readonly wrapped: boolean; readonly depth?: number }): Move => ({
  name: `name-${index}.eth`,
  depth: options.depth ?? 0,
  wrapped: options.wrapped,
  tokenId: BigInt(index),
  holder: alice,
  target: controller,
  data: { label: `name-${index}`, owner: alice, subregistry: zeroAddress, resolver: zeroAddress }
})

const tokensOf = (data: `0x${string}`) => {
  const decoded = decodeFunctionData({ abi: Abis.v1.nameWrapper, data })
  if (decoded.functionName === "safeBatchTransferFrom") return decoded.args[2].length
  if (decoded.functionName === "safeTransferFrom") return 1

  return 0
}

describe("transferParts", () => {
  it("splits a holder's wrapped names into NameWrapper transfers of at most maxWrappedPerTransfer tokens", () => {
    const names = Arr.range(1, maxWrappedPerTransfer + 1)
    const parts = transferParts(contracts, Arr.map(names, (index) => move(index, { wrapped: true })))

    assert.deepStrictEqual(Arr.map(parts, (part) => tokensOf(part.calls[0]?.data ?? "0x")), [maxWrappedPerTransfer, 1])
  })

  it("transfers parents before their locked children, each registrar name on its own", () => {
    const parts = transferParts(contracts, [
      move(1, { wrapped: true, depth: 1 }),
      move(2, { wrapped: false }),
      move(3, { wrapped: false })
    ])

    assert.deepStrictEqual(Arr.map(parts, (part) => [part.depth, part.calls[0]?.to]), [
      [0, contracts.baseRegistrar],
      [0, contracts.baseRegistrar],
      [1, contracts.nameWrapper]
    ])
  })
})
