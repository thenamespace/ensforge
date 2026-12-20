import { assert, describe, it } from "@effect/vitest"
import * as Abis from "@ensforge/contracts/Abis"
import { maxWrappedPerTransfer } from "@ensforge/sdk/internal/migration/gas"
import { helperParts, type Move, transferParts } from "@ensforge/sdk/internal/migration/moves"
import * as Arr from "effect/Array"
import { type Address, decodeFunctionData, toHex, zeroAddress } from "viem"
import { packetToBytes } from "viem/ens"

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

describe("helperParts", () => {
  const helper = {
    migrationHelper: "0x00000000000000000000000000000000000000d1",
    unlockedMigrationController: "0x00000000000000000000000000000000000000c2",
    lockedMigrationController: "0x00000000000000000000000000000000000000c3"
  } as const satisfies Record<string, Address>
  const wrapperRegistry: Address = "0x00000000000000000000000000000000000000c4"
  const at = (index: number, target: Address, options: { readonly wrapped: boolean; readonly depth?: number }) => ({
    ...move(index, options),
    target
  })

  // M27: through the signer's HCA, MigrationHelper moves the tokens, so the HCA never becomes their operator.
  it("sorts one holder's names into MigrationHelper's unwrapped, unlocked, locked and locked-children lists", () => {
    const child = { ...at(4, wrapperRegistry, { wrapped: true, depth: 1 }), name: "child.name-3.eth" }
    const parts = helperParts(helper, [
      at(1, helper.unlockedMigrationController, { wrapped: false }),
      at(2, helper.unlockedMigrationController, { wrapped: true }),
      at(3, helper.lockedMigrationController, { wrapped: true }),
      child
    ])
    const decoded = Arr.map(
      parts,
      (part) => decodeFunctionData({ abi: Abis.v2.migrationHelper, data: part.calls[0]?.data ?? "0x" })
    )

    assert.deepStrictEqual(Arr.map(parts, (part) => [part.depth, part.calls[0]?.to]), [
      [0, helper.migrationHelper],
      [1, helper.migrationHelper]
    ])
    // Labels stand for each name's `LibMigration.Data`, which the call carries unchanged.
    const labels = Arr.map(decoded, (call) => {
      const [unwrapped, unlocked, locked, children] = call.functionName === "migrate" ? call.args : [[], [], [], []]
      const of = (data: { readonly label: string }) => data.label

      return [
        Arr.map(unwrapped, of),
        Arr.map(unlocked, (group) => Arr.map(group, of)),
        Arr.map(locked, (group) => Arr.map(group, of)),
        Arr.map(children, (entry) => [entry.parentName, Arr.map(entry.groups, (group) => Arr.map(group, of))])
      ]
    })
    assert.deepStrictEqual(labels, [
      [["name-1"], [["name-2"]], [["name-3"]], []],
      [[], [], [], [[toHex(packetToBytes("name-3.eth")), [["name-4"]]]]]
    ])
  })

  it("splits a holder's names into calls of at most maxWrappedPerTransfer names", () => {
    const names = Arr.range(1, maxWrappedPerTransfer + 1)
    const parts = helperParts(
      helper,
      Arr.map(names, (index) => at(index, helper.lockedMigrationController, { wrapped: true }))
    )

    assert.strictEqual(parts.length, 2)
  })
})
