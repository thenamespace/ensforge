import { assert, describe, it } from "@effect/vitest"
import * as Cbor from "@ensforge/sdk/internal/records/cbor"
import * as cborg from "cborg"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { bytesToHex, type Hex, hexToBytes } from "viem"

// cborg 6 is the reference: ensforge 1.2 wrote and read ABI records with it.
const Leaf = Schema.Union([Schema.Number, Schema.Int, Schema.String, Schema.Boolean, Schema.Null, Schema.Undefined])
const Value = Schema.Union([
  Schema.Json,
  Leaf,
  Schema.Array(Leaf),
  Schema.Record(Schema.String, Schema.Union([Leaf, Schema.Array(Leaf)]))
])
const Bytes = Schema.Array(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 255 })))
// Heads of items with lengths or contents, so that random tails exercise them.
const Head = Schema.Literals([
  "",
  "9f",
  "bf",
  "a1",
  "82",
  "a2",
  "bf61",
  "9f9f",
  "f9",
  "fa",
  "fb",
  "7b",
  "1b",
  "3b",
  "a16161"
])

const encoded = (value: unknown) => bytesToHex(Result.getOrThrow(Cbor.encode(value)))
const decoded = (data: Hex) => Result.getOrThrow(Cbor.decode(hexToBytes(data)))
const reference = (bytes: Uint8Array) => Result.try(() => cborg.decode(bytes))

describe("cbor", () => {
  it("encodes RFC 8949's examples with the shortest heads", () => {
    const cases = [
      [0, "0x00"],
      [23, "0x17"],
      [24, "0x1818"],
      [100, "0x1864"],
      [1000, "0x1903e8"],
      [1_000_000, "0x1a000f4240"],
      [1_000_000_000_000, "0x1b000000e8d4a51000"],
      [-1, "0x20"],
      [-100, "0x3863"],
      [-1000, "0x3903e7"],
      // Integral numbers are integers, the rest the smallest float that holds them.
      [-0, "0x00"],
      [1.5, "0xf93e00"],
      [1.1, "0xfb3ff199999999999a"],
      [-4.1, "0xfbc010666666666666"],
      [5.960464477539063e-8, "0xf90001"],
      [0.00006103515625, "0xf90400"],
      [3.4028234663852886e38, "0xfa7f7fffff"],
      [1e300, "0xfb7e37e43c8800759c"],
      [Infinity, "0xf97c00"],
      [-Infinity, "0xf9fc00"],
      [NaN, "0xf97e00"],
      // cborg keeps one significand bit of a subnormal half, so three halves' worth takes a float32.
      [3 * 2 ** -24, "0xfa34400000"],
      [false, "0xf4"],
      [true, "0xf5"],
      [null, "0xf6"],
      [undefined, "0xf7"],
      ["", "0x60"],
      ["IETF", "0x6449455446"],
      ["ü", "0x62c3bc"],
      ["水", "0x63e6b0b4"],
      [[], "0x80"],
      [[1, [2, 3], [4, 5]], "0x8301820203820405"],
      [
        Array.from({ length: 25 }, (_, index) => index + 1),
        "0x98190102030405060708090a0b0c0d0e0f101112131415161718181819"
      ],
      [{}, "0xa0"],
      [{ b: [2, 3], a: 1 }, "0xa26161016162820203"],
      // Keys sort by encoded length, then bytes.
      [{ aa: 1, b: 2 }, "0xa261620262616101"],
      [["a", { b: "c" }], "0x826161a161626163"]
    ] as const
    for (const [value, expected] of cases) assert.strictEqual(encoded(value), expected, String(value))
  })

  it("refuses values JSON has no type for", () => {
    for (
      const value of [BigInt(1), () => 1, new Map(), new Uint8Array(1), new Date(0), [Symbol("x")], { a: new Set() }]
    ) {
      assert.isTrue(Result.isFailure(Cbor.encode(value)), typeof value)
    }
  })

  it("decodes definite, indefinite and non-shortest items", () => {
    const cases = [
      ["0x1817", 23],
      ["0x1b0000000000000017", 23],
      ["0x3b001ffffffffffffe", -Number.MAX_SAFE_INTEGER],
      ["0xf93c00", 1],
      ["0xfa47c35000", 100_000],
      ["0x9fff", []],
      ["0x9f018202039f0405ffff", [1, [2, 3], [4, 5]]],
      ["0xbf61610161629f0203ffff", { a: 1, b: [2, 3] }],
      ["0xa26161016161f5", { a: true }],
      ["0xa1695f5f70726f746f5f5f01", JSON.parse("{\"__proto__\":1}")]
    ] as const
    for (const [data, value] of cases) assert.deepStrictEqual(decoded(data), value, data)
  })

  it("refuses malformed items and those JSON has no type for", () => {
    const cases = [
      "0x",
      "0xff",
      "0x1901",
      "0x0000",
      "0x1c",
      "0x83010203ff",
      "0x8201",
      "0x9f01",
      "0xa101",
      "0xa10102",
      "0xa1616101ff",
      "0x43010203",
      "0x7f6161ff",
      "0xc11a514b67b0",
      "0xf0",
      "0xf818",
      "0x1b0020000000000000",
      "0x3b0020000000000000"
    ] as const
    for (const data of cases) assert.isTrue(Result.isFailure(Cbor.decode(hexToBytes(data as Hex))), data)
  })

  it(
    "refuses items nested deeper than 64 levels instead of overflowing the stack",
    { meta: { cases: ["K27"] } },
    () => {
      const nested = (depth: number) => Uint8Array.from([...new Uint8Array(depth).fill(0x81), 0x00])

      assert.isTrue(Result.isSuccess(Cbor.decode(nested(64))))
      assert.isTrue(Result.isFailure(Cbor.decode(nested(65))))
      assert.isTrue(Result.isFailure(Cbor.decode(nested(200_000))))
    }
  )

  it.prop("encodes JSON values as cborg does", { value: Value }, ({ value }) => {
    assert.strictEqual(encoded(value), bytesToHex(cborg.encode(value)))
  })

  it.prop("decodes what it encodes as cborg does", { value: Value }, ({ value }) => {
    const bytes = Result.getOrThrow(Cbor.encode(value))

    assert.deepStrictEqual(Result.getOrThrow(Cbor.decode(bytes)), cborg.decode(bytes))
  })

  it.prop("decodes any bytes as cborg does, or refuses them", { head: Head, tail: Bytes }, ({ head, tail }) => {
    const bytes = Uint8Array.from([...hexToBytes(`0x${head}`), ...tail])
    const ours = Cbor.decode(bytes)
    const theirs = reference(bytes)

    if (Result.isSuccess(ours)) {
      assert.deepStrictEqual(Result.getOrThrow(theirs), ours.success)

      return
    }

    // cborg also reads byte strings and big integers, which JSON has no type for.
    const nonJson = Result.map(
      theirs,
      (value) =>
        JSON.stringify(value, (_, item) => Predicate.isBigInt(item) || item instanceof Uint8Array ? "non-JSON" : item)
    )
    assert.isTrue(Result.isFailure(nonJson) || (nonJson.success ?? "").includes("non-JSON"), bytesToHex(bytes))
  })
})
