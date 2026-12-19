import { assert, describe, it } from "@effect/vitest"
import { CoinType, type InputError } from "@ensforge/sdk"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"
import { checksumAddress, getAddress, keccak256, toHex } from "viem"

const base = BigInt(2_147_492_101)
const vitalik = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
const ChainId = Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 0, maximum: 0x7fff_ffff })))

const tagOf = <A>(result: Result.Result<A, InputError.InputError>) =>
  Result.isFailure(result) ? result.failure.reason._tag : undefined

describe("CoinType", () => {
  it("maps chains to ENSIP-11 coin types and rejects IDs out of range", () => {
    assert.strictEqual(CoinType.fromChainIdUnsafe(1), BigInt(60))
    assert.strictEqual(CoinType.fromChainIdUnsafe(0), BigInt(0x8000_0000))
    assert.strictEqual(CoinType.fromChainIdUnsafe(8453), base)
    assert.strictEqual(CoinType.fromChainIdUnsafe(0x7fff_ffff), BigInt(0xffff_ffff))

    for (const chainId of [-1, 1.5, 0x8000_0000, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      assert.strictEqual(tagOf(CoinType.fromChainId(chainId)), "InvalidCoinType", String(chainId))
    }
  })

  it.prop("inverts fromChainId with toChainId", { chainId: ChainId }, ({ chainId }) => {
    const coinType = CoinType.fromChainIdUnsafe(chainId)

    return CoinType.isEvm(coinType) && CoinType.toChainId(coinType) === chainId
  })

  it("reads symbols, numbers and chains, and rejects the rest", () => {
    const cases = [["btc", 0], ["BTC", 0], ["ltc", 2], ["eth", 60], ["sol", 501], ["base", base]] as const
    for (const [input, expected] of cases) {
      assert.strictEqual(CoinType.fromInputUnsafe(input), BigInt(expected), input)
    }
    assert.strictEqual(CoinType.fromInputUnsafe(BigInt(5)), BigInt(5))
    assert.strictEqual(CoinType.fromInputUnsafe({ chainId: 8453 }), base)

    for (const input of ["", "nope", "60", BigInt(-1), { chainId: -1 }, { chainId: 0x8000_0000 }]) {
      assert.strictEqual(tagOf(CoinType.fromInput(input)), "InvalidCoinType", String(input))
    }
  })

  it("classifies coin types", { meta: { cases: ["K11"] } }, () => {
    const cases = [
      [BigInt(0), false, null, "btc"],
      [BigInt(60), true, 1, "eth"],
      [BigInt(0x7fff_ffff), false, null, null],
      [BigInt(0x8000_0000), true, 0, "default"],
      [base, true, 8453, "base"],
      // ENSIP-11 stops at `0x80000000 | (2^31 - 1)`.
      [BigInt(0x1_0000_0000), false, null, null]
    ] as const
    for (const [coinType, evm, chainId, symbol] of cases) {
      assert.strictEqual(CoinType.isEvm(coinType), evm, String(coinType))
      assert.strictEqual(CoinType.toChainId(coinType), chainId, String(coinType))
      assert.strictEqual(CoinType.toSymbol(coinType), symbol, String(coinType))
    }
  })

  it("keeps the SLIP-44 types of Avalanche, RSK and the legacy EVM coins", { meta: { cases: ["K12", "K13"] } }, () => {
    assert.strictEqual(CoinType.fromInputUnsafe("avax"), BigInt(9000))
    assert.strictEqual(CoinType.fromInputUnsafe("rbtc"), BigInt(137))
    assert.strictEqual(CoinType.fromInputUnsafe("etcLegacy"), BigInt(61))
    assert.strictEqual(CoinType.fromInputUnsafe("etc"), CoinType.fromChainIdUnsafe(61))
    assert.isFalse(CoinType.isEvm(BigInt(61)))
    assert.strictEqual(CoinType.decodeAddressUnsafe(BigInt(61), Str.toLowerCase(vitalik)), vitalik)
  })

  it("stores EVM addresses as 20 bytes and checks mixed-case checksums", { meta: { cases: ["K07"] } }, () => {
    for (const coinType of [BigInt(60), base]) {
      assert.strictEqual(CoinType.encodeAddressUnsafe(coinType, vitalik), Str.toLowerCase(vitalik))
      assert.strictEqual(CoinType.decodeAddressUnsafe(coinType, Str.toLowerCase(vitalik)), vitalik)
    }
    assert.strictEqual(
      CoinType.encodeAddressUnsafe(BigInt(60), `0x${Str.toUpperCase(vitalik.slice(2))}`),
      Str.toLowerCase(vitalik)
    )

    for (const address of [Str.replace("d8dA", "D8dA")(vitalik), "", "0x123", "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"]) {
      assert.strictEqual(tagOf(CoinType.encodeAddress(BigInt(60), address)), "InvalidAddress", address)
    }
  })

  it("decodes empty records and the zero address as null", () => {
    assert.isNull(CoinType.decodeAddressUnsafe(BigInt(60), "0x"))
    assert.isNull(CoinType.decodeAddressUnsafe(base, "0x0000000000000000000000000000000000000000"))
    assert.isNull(CoinType.decodeAddressUnsafe(BigInt(0), "0x"))
  })

  it("rejects malformed EVM bytes", { meta: { cases: ["K06"] } }, () => {
    for (const data of ["0x1234", `0x${Str.repeat(12)("00")}${Str.repeat(20)("ab")}`] as const) {
      assert.strictEqual(tagOf(CoinType.decodeAddress(BigInt(60), data)), "InvalidAddress", data)
    }
  })

  it.prop(
    "decodes what it encodes for every EVM chain",
    { seed: ChainId, chainId: ChainId },
    ({ chainId, seed }) => {
      const address = getAddress(keccak256(toHex(seed)).slice(0, 42))
      const coinType = CoinType.fromChainIdUnsafe(chainId)

      return CoinType.decodeAddressUnsafe(coinType, CoinType.encodeAddressUnsafe(coinType, address)) === address
    }
  )

  it("routes non-EVM coins to their codec", { meta: { cases: ["K08", "K10"] } }, () => {
    const script = "0x76a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1888ac"

    assert.strictEqual(CoinType.encodeAddressUnsafe(BigInt(0), "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"), script)
    assert.strictEqual(CoinType.decodeAddressUnsafe(BigInt(0), script), "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa")
    // RSK checksums with its chain ID 30 (EIP-1191), not EIP-55.
    assert.strictEqual(
      CoinType.decodeAddressUnsafe(BigInt(137), Str.toLowerCase(vitalik)),
      checksumAddress(vitalik, 30)
    )
    // Each format of a Bitcoin Cash address stores the same bytes.
    assert.strictEqual(
      CoinType.encodeAddressUnsafe(BigInt(145), "bitcoincash:qpm2qsznhks23z7629mms6s4cwef74vcwvy22gdx6a"),
      CoinType.encodeAddressUnsafe(BigInt(145), "1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu")
    )

    for (
      const [coinType, address] of [[0, ""], [0, vitalik], [0, "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb"], [
        501,
        "TYPE"
      ]] as const
    ) {
      assert.strictEqual(tagOf(CoinType.encodeAddress(BigInt(coinType), address)), "InvalidAddress", address)
    }
    assert.strictEqual(tagOf(CoinType.decodeAddress(BigInt(0), "0x010203")), "InvalidAddress")
  })

  it("rejects coins without a codec", { meta: { cases: ["K14"] } }, () => {
    // EOS (194) is one of the coins address-encoder 3 dropped.
    assert.strictEqual(tagOf(CoinType.fromInput("eos")), "InvalidCoinType")
    assert.strictEqual(tagOf(CoinType.encodeAddress(BigInt(194), "eosio")), "InvalidCoinType")
    assert.strictEqual(tagOf(CoinType.decodeAddress(BigInt(194), "0x01")), "InvalidCoinType")
    assert.strictEqual(tagOf(CoinType.decodeAddress(BigInt(123_456_789), "0x01")), "InvalidCoinType")
  })
})
