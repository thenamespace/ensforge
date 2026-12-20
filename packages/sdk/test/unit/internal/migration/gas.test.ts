import { assert, describe, it } from "@effect/vitest"
import * as Abis from "@ensforge/contracts/Abis"
import { callGas, maxWrappedPerTransfer, packByGas, stepGasBudget } from "@ensforge/sdk/internal/migration/gas"
import type * as Plan from "@ensforge/sdk/Plan"
import * as Arr from "effect/Array"
import * as Schema from "effect/Schema"
import { encodeFunctionData, type Hex, zeroAddress } from "viem"

const holder = "0x00000000000000000000000000000000000000a1"
const controller = "0x00000000000000000000000000000000000000c1"

// One NameWrapper batch moving `count` tokens, as the migration's transfer step sends it.
const batch = (count: number): Plan.Call => ({
  to: zeroAddress,
  data: encodeFunctionData({
    abi: Abis.v1.nameWrapper,
    functionName: "safeBatchTransferFrom",
    args: [holder, controller, Arr.makeBy(count, BigInt), Arr.makeBy(count, () => 1n), "0x"]
  }),
  value: 0n
})

const registrarTransfer: Plan.Call = {
  to: zeroAddress,
  data: encodeFunctionData({
    abi: Abis.v1.baseRegistrar,
    functionName: "safeTransferFrom",
    args: [holder, controller, 1n, "0x"]
  }),
  value: 0n
}

// A call that stores `bytes` of data, such as a record write.
const stored = (bytes: number): Plan.Call => ({
  to: zeroAddress,
  data: `0x12345678${"ab".repeat(bytes)}` as Hex,
  value: 0n
})

const Calls = Schema.Array(Schema.Union([
  Schema.Struct({ wrapped: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: maxWrappedPerTransfer })) }),
  Schema.Struct({ stored: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 4_000 })) }),
  Schema.Struct({ registrar: Schema.Literal(true) })
]))

describe("migration gas", () => {
  it("moves 100 wrapped names in steps under 15M gas (M23)", () => {
    const calls = Arr.map(Arr.chunksOf(Arr.range(1, 100), maxWrappedPerTransfer), (chunk) => batch(chunk.length))

    const packs = packByGas(calls)

    assert.strictEqual(calls.length, Math.ceil(100 / maxWrappedPerTransfer))
    assert.strictEqual(packs.length, calls.length)
    assert.isTrue(packs.every((pack) => pack.gas <= stepGasBudget))
  })

  it("fits a batch of maxWrappedPerTransfer tokens in one step, and not one more", () => {
    const [full] = packByGas([batch(maxWrappedPerTransfer)])

    assert.isTrue(full !== undefined && full.gas <= stepGasBudget)
    assert.isTrue((packByGas([batch(maxWrappedPerTransfer + 1)])[0]?.gas ?? 0n) > stepGasBudget)
  })

  it("prices transfers by the tokens they move, and other calls by the bytes they store", () => {
    assert.strictEqual(callGas(batch(3)), 3n * callGas(batch(1)))
    assert.isTrue(callGas(registrarTransfer) < callGas(batch(1)))
    assert.isTrue(callGas(stored(1_000)) > callGas(stored(10)))
  })

  it.prop(
    "keeps the calls' order and never exceeds the budget",
    { specs: Calls },
    ({ specs }) => {
      const calls = Arr.map(
        specs,
        (spec) => "wrapped" in spec ? batch(spec.wrapped) : "stored" in spec ? stored(spec.stored) : registrarTransfer
      )

      const packs = packByGas(calls)

      return Arr.flatMap(packs, (pack) => pack.calls).every((call, index) => call === calls[index])
        && Arr.flatMap(packs, (pack) => pack.calls).length === calls.length
        && packs.every((pack) => pack.gas <= stepGasBudget && pack.calls.length > 0)
    }
  )
})
