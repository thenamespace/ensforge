import { assert, describe, it } from "@effect/vitest"
import * as Abis from "@ensforge/contracts/Abis"
import { maxWrappedPerTransfer } from "@ensforge/sdk/internal/migration/gas"
import type { Part, StepKind } from "@ensforge/sdk/internal/migration/model"
import { assembleSteps } from "@ensforge/sdk/internal/migration/steps"
import * as Arr from "effect/Array"
import * as Result from "effect/Result"
import { encodeFunctionData, zeroAddress } from "viem"

const call = { to: zeroAddress, data: "0x12345678", value: 0n } as const

const part = (kind: StepKind, depth = 0, from?: "signer"): Part => ({
  kind,
  name: "name.eth",
  depth,
  calls: [call],
  ...(from === undefined ? {} : { from })
})

const assemble = (parts: ReadonlyArray<Part>, routed = false) =>
  assembleSteps(parts, { names: ["name.eth"], routed, context: { operation: "Migration.migrate" } })

const ids = (parts: ReadonlyArray<Part>, routed = false) =>
  Arr.map(Result.getOrThrow(assemble(parts, routed)).steps, (step) => step.id)

const codes = (parts: ReadonlyArray<Part>, routed = false) =>
  Arr.map(Result.getOrThrow(assemble(parts, routed)).warnings, (warning) => warning.code)

describe("migration steps", () => {
  it("orders steps by kind, and transfers parent-first by depth", () => {
    const parts = [
      part("manager"),
      part("wrapped-subnames", 2),
      part("migrate", 2),
      part("records-after"),
      part("migrate", 1),
      part("setup"),
      part("undelegate", 0, "signer"),
      part("wrapped-subnames", 1),
      part("records"),
      part("subnames"),
      part("delegate", 0, "signer")
    ]

    assert.deepStrictEqual(ids(parts), [
      "delegate",
      "setup",
      "subnames",
      "records",
      "migrate",
      "wrapped-subnames",
      "migrate-children-1",
      "wrapped-subnames-children-1",
      "records-after",
      "undelegate",
      "manager"
    ])
  })

  it("numbers transfers from the shallowest name that moves, with a resumed parent's registrations first", () => {
    assert.deepStrictEqual(ids([part("migrate", 1), part("wrapped-subnames", 0)]), ["migrate", "wrapped-subnames"])
    assert.deepStrictEqual(ids([part("migrate", 2), part("migrate", 3)]), ["migrate", "migrate-children-1"])
  })

  it("sends delegate and undelegate from the signer, and sizes every step", () => {
    const { steps } = Result.getOrThrow(assemble([part("delegate", 0, "signer"), part("migrate"), part("manager")]))

    assert.deepStrictEqual(Arr.map(steps, (step) => step.from), ["signer", undefined, undefined])
    assert.isTrue(steps.every((step) => step.gas !== undefined && step.gas > 0n))
  })

  it("splits a kind over 15M gas into -2, -3 steps", () => {
    const batch = {
      to: zeroAddress,
      data: encodeFunctionData({
        abi: Abis.v1.nameWrapper,
        functionName: "safeBatchTransferFrom",
        args: [
          zeroAddress,
          zeroAddress,
          Arr.makeBy(maxWrappedPerTransfer, BigInt),
          Arr.makeBy(maxWrappedPerTransfer, () => 1n),
          "0x"
        ]
      }),
      value: 0n
    }
    const migrate: Part = { kind: "migrate", name: "name.eth", depth: 0, calls: [batch, batch, batch] }

    assert.deepStrictEqual(ids([migrate]), ["migrate", "migrate-2", "migrate-3"])
  })

  it("warns NOT_ATOMIC only for unrouted plans with steps after the transfer (L27)", () => {
    assert.deepStrictEqual(codes([part("setup"), part("migrate")]), [])
    assert.deepStrictEqual(codes([part("migrate"), part("manager")]), ["NOT_ATOMIC"])
    assert.deepStrictEqual(codes([part("migrate"), part("manager")], true), [])
    assert.deepStrictEqual(codes([part("migrate"), part("records-after")]), ["NOT_ATOMIC", "RECORDS_AFTER_MIGRATION"])
  })

  it("fails with AlreadyMigrated when nothing is left to send", () => {
    const result = assemble([{ kind: "wrapped-subnames", name: "name.eth", depth: 0, calls: [] }])

    assert.isTrue(Result.isFailure(result))
    if (Result.isFailure(result)) {
      assert.strictEqual(result.failure.reason._tag, "AlreadyMigrated")
      assert.strictEqual(result.failure.ensName, "name.eth")
    }
  })
})
