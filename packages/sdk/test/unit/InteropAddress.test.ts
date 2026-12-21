import { assert, describe, it } from "@effect/vitest"
import { InteropAddress } from "@ensforge/sdk"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { bytesToHex, getAddress } from "viem"

const vitalik = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
// ERC-7930's Solana mainnet chain reference and address.
const solanaReference = "0x45296998a6f8e2a784db5d9f95e18fc23f70441a1039446801089879b08c7ef0"
const solanaAddress = "0x05333498d5aea4ae009585c43f7b8c30df8e70187d4a713d134f977fc8dfe0b5"

const detailOf = <A>(result: Result.Result<A, { readonly reason: { readonly _tag: string } }>) =>
  Result.isFailure(result) ? result.failure.reason._tag : undefined

describe("InteropAddress", () => {
  it("encodes and decodes ERC-7930's examples", { meta: { cases: ["K44"] } }, () => {
    const cases = [
      [
        "0x00010000010114d8da6bf26964af9d7eed9e03e53415d37aa96045",
        { _tag: "Evm", chainId: 1, address: vitalik }
      ],
      [
        `0x0001000220${solanaReference.slice(2)}20${solanaAddress.slice(2)}`,
        { _tag: "Other", chainType: 2, chainReference: solanaReference, address: solanaAddress }
      ],
      ["0x000100000014d8da6bf26964af9d7eed9e03e53415d37aa96045", { _tag: "Evm", chainId: null, address: vitalik }],
      [
        `0x0001000220${solanaReference.slice(2)}00`,
        { _tag: "Other", chainType: 2, chainReference: solanaReference, address: null }
      ]
    ] as const
    for (const [encoded, decoded] of cases) {
      assert.deepStrictEqual(InteropAddress.decodeUnsafe(encoded), decoded, encoded)
      assert.strictEqual(InteropAddress.encodeUnsafe(decoded), encoded, encoded)
    }
  })

  it("writes EVM chain ids big-endian in the fewest bytes (CAIP-350)", () => {
    const cases = [[1, "01"], [10, "0a"], [8453, "2105"], [11_155_111, "aa36a7"]] as const
    for (const [chainId, reference] of cases) {
      const length = (reference.length / 2).toString(16).padStart(2, "0")
      assert.strictEqual(InteropAddress.encodeUnsafe({ chainId }), `0x00010000${length}${reference}00`)
    }
  })

  it("decodes uppercase hex and checksums EVM addresses", () => {
    const decoded = InteropAddress.decodeUnsafe("0x00010000010114D8DA6BF26964AF9D7EED9E03E53415D37AA96045")

    assert.strictEqual(decoded.address, vitalik)
  })

  it("refuses bytes that are not a version 1 interoperable address", { meta: { cases: ["K44"] } }, () => {
    const address = "d8da6bf26964af9d7eed9e03e53415d37aa96045"
    const cases = [
      "",
      "0x0001",
      "0x0001000001011",
      "0x00010000010114zzda6bf26964af9d7eed9e03e53415d37aa96045",
      `0x00020000010114${address}`,
      `0x00010000010114${address.slice(0, 20)}`,
      `0x00010000010114${address}00`,
      "0x0001000000",
      "0x000100000000",
      // EVM: a chain reference with a leading zero byte, an address that is not 20 bytes, a chain id past 2^53.
      `0x0001000002000114${address}`,
      `0x00010000010115${address}00`,
      "0x0001000008ffffffffffffffff00"
    ]
    for (const data of cases) assert.strictEqual(detailOf(InteropAddress.decode(data)), "InvalidInteropAddress", data)
  })

  it("refuses to encode an empty, unbounded or misplaced input", () => {
    const cases: ReadonlyArray<InteropAddress.Input> = [
      {},
      { chainId: 0 },
      { chainId: 1.5 },
      { chainId: 2 ** 53 },
      { address: "0x12" },
      { chainId: 1, address: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96046" },
      { chainType: 0, address: vitalik },
      { chainType: 0x1_0000, address: "0x01" },
      { chainType: 2 },
      { chainType: 2, address: `0x${"00".repeat(256)}` },
      { chainType: 2, chainReference: "0x123" }
    ]
    for (const input of cases) {
      assert.strictEqual(detailOf(InteropAddress.encode(input)), "InvalidInteropAddress", JSON.stringify(input))
    }
  })

  it.prop(
    "reads back every EVM chain id and address it writes",
    {
      chainId: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER })),
      address: Schema.Uint8Array.check(Schema.isBetweenLength(20, 20))
    },
    ({ address, chainId }) => {
      const input = { chainId, address: getAddress(bytesToHex(address)) }

      assert.deepStrictEqual(InteropAddress.decodeUnsafe(InteropAddress.encodeUnsafe(input)), { _tag: "Evm", ...input })
    }
  )
})
