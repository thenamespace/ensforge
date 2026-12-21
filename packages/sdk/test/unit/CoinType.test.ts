import { assert, describe, it } from "@effect/vitest"
import { nonEvmCoinTypeToNameMap } from "@ensdomains/address-encoder"
import { CoinType, type InputError } from "@ensforge/sdk"
import * as Codecs from "@ensforge/sdk/effect/CoinType"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"
import { checksumAddress, getAddress, keccak256, toHex } from "viem"

const base = BigInt(2_147_492_101)
const vitalik = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
const ChainId = Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 0, maximum: 0x7fff_ffff })))

const tagOf = <A>(result: Result.Result<A, InputError.InputError>) =>
  Result.isFailure(result) ? result.failure.reason._tag : undefined
const failureOf = <A>(effect: Effect.Effect<A, InputError.InputError>) => Effect.map(Effect.result(effect), tagOf)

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

  it("lists every coin by ascending coin type, each taking its symbol back to its coin type and chain", () => {
    const coins = CoinType.list()

    assert.deepStrictEqual(coins.slice(0, 2), [
      { coinType: BigInt(0), symbol: "btc", name: "Bitcoin", chainId: null },
      { coinType: BigInt(2), symbol: "ltc", name: "Litecoin", chainId: null }
    ])
    assert.deepInclude(coins, { coinType: BigInt(60), symbol: "eth", name: "Ethereum", chainId: 1 })
    assert.deepInclude(coins, { coinType: base, symbol: "base", name: "Base", chainId: 8453 })
    assert.isTrue(
      coins.every((coin, index) => index === 0 || (coins[index - 1]?.coinType ?? BigInt(-1)) < coin.coinType)
    )
    assert.isTrue(coins.every((coin) => CoinType.fromInputUnsafe(coin.symbol) === coin.coinType))
  })

  it.effect(
    "keeps the SLIP-44 types of Avalanche, RSK and the legacy EVM coins",
    () =>
      Effect.gen(function*() {
        assert.strictEqual(CoinType.fromInputUnsafe("avax"), BigInt(9000))
        assert.strictEqual(CoinType.fromInputUnsafe("rbtc"), BigInt(137))
        assert.strictEqual(CoinType.fromInputUnsafe("etcLegacy"), BigInt(61))
        assert.strictEqual(CoinType.fromInputUnsafe("etc"), CoinType.fromChainIdUnsafe(61))
        assert.isFalse(CoinType.isEvm(BigInt(61)))
        assert.strictEqual(yield* Codecs.decodeAddress(BigInt(61), Str.toLowerCase(vitalik)), vitalik)
      }),
    { meta: { cases: ["K12", "K13"] } }
  )

  it.effect(
    "stores EVM addresses as 20 bytes and checks mixed-case checksums",
    () =>
      Effect.gen(function*() {
        for (const coinType of [BigInt(60), base]) {
          assert.strictEqual(yield* Codecs.encodeAddress(coinType, vitalik), Str.toLowerCase(vitalik))
          assert.strictEqual(yield* Codecs.decodeAddress(coinType, Str.toLowerCase(vitalik)), vitalik)
        }
        assert.strictEqual(
          yield* Codecs.encodeAddress(BigInt(60), `0x${Str.toUpperCase(vitalik.slice(2))}`),
          Str.toLowerCase(vitalik)
        )

        for (
          const address of [Str.replace("d8dA", "D8dA")(vitalik), "", "0x123", "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"]
        ) {
          assert.strictEqual(yield* failureOf(Codecs.encodeAddress(BigInt(60), address)), "InvalidAddress", address)
        }
      }),
    { meta: { cases: ["K07"] } }
  )

  it.effect("decodes empty records and the zero address as null", () =>
    Effect.gen(function*() {
      assert.isNull(yield* Codecs.decodeAddress(BigInt(60), "0x"))
      assert.isNull(yield* Codecs.decodeAddress(base, "0x0000000000000000000000000000000000000000"))
      assert.isNull(yield* Codecs.decodeAddress(BigInt(0), "0x"))
    }))

  it.effect(
    "rejects malformed EVM bytes",
    () =>
      Effect.gen(function*() {
        for (const data of ["0x1234", `0x${Str.repeat(12)("00")}${Str.repeat(20)("ab")}`] as const) {
          assert.strictEqual(yield* failureOf(Codecs.decodeAddress(BigInt(60), data)), "InvalidAddress", data)
        }
      }),
    { meta: { cases: ["K06"] } }
  )

  it.effect.prop(
    "decodes what it encodes for every EVM chain",
    { seed: ChainId, chainId: ChainId },
    ({ chainId, seed }) =>
      Effect.gen(function*() {
        const address = getAddress(keccak256(toHex(seed)).slice(0, 42))
        const coinType = CoinType.fromChainIdUnsafe(chainId)

        return (yield* Codecs.decodeAddress(coinType, yield* Codecs.encodeAddress(coinType, address))) === address
      })
  )

  it.effect(
    "routes non-EVM coins to their codec",
    () =>
      Effect.gen(function*() {
        const script = "0x76a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1888ac"

        assert.strictEqual(yield* Codecs.encodeAddress(BigInt(0), "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"), script)
        assert.strictEqual(yield* Codecs.decodeAddress(BigInt(0), script), "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa")
        // RSK checksums with its chain ID 30 (EIP-1191), not EIP-55.
        assert.strictEqual(
          yield* Codecs.decodeAddress(BigInt(137), Str.toLowerCase(vitalik)),
          checksumAddress(vitalik, 30)
        )
        // Each format of a Bitcoin Cash address stores the same bytes.
        assert.strictEqual(
          yield* Codecs.encodeAddress(BigInt(145), "bitcoincash:qpm2qsznhks23z7629mms6s4cwef74vcwvy22gdx6a"),
          yield* Codecs.encodeAddress(BigInt(145), "1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu")
        )

        const invalid = [[0, ""], [0, vitalik], [0, "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb"], [501, "TYPE"]] as const
        for (const [coinType, address] of invalid) {
          assert.strictEqual(
            yield* failureOf(Codecs.encodeAddress(BigInt(coinType), address)),
            "InvalidAddress",
            address
          )
        }
        assert.strictEqual(yield* failureOf(Codecs.decodeAddress(BigInt(0), "0x010203")), "InvalidAddress")
      }),
    { meta: { cases: ["K08", "K10"] } }
  )

  it.effect("loads a codec for every non-EVM coin address-encoder knows", () =>
    Effect.gen(function*() {
      for (const [coinType, [name]] of Object.entries(nonEvmCoinTypeToNameMap)) {
        if (coinType === "60") continue
        assert.notStrictEqual(yield* failureOf(Codecs.decodeAddress(BigInt(coinType), "0x01")), "InvalidCoinType", name)
      }
    }))

  it.effect(
    "rejects coins without a codec",
    () =>
      Effect.gen(function*() {
        // EOS (194) is one of the coins address-encoder 3 dropped.
        assert.strictEqual(tagOf(CoinType.fromInput("eos")), "InvalidCoinType")
        assert.strictEqual(yield* failureOf(Codecs.encodeAddress(BigInt(194), "eosio")), "InvalidCoinType")
        assert.strictEqual(yield* failureOf(Codecs.decodeAddress(BigInt(194), "0x01")), "InvalidCoinType")
        assert.strictEqual(yield* failureOf(Codecs.decodeAddress(BigInt(123_456_789), "0x01")), "InvalidCoinType")
      }),
    { meta: { cases: ["K14"] } }
  )

  it("encodes and decodes through the Promise API", async () => {
    assert.strictEqual(await CoinType.encodeAddress(BigInt(60), vitalik), Str.toLowerCase(vitalik))
    assert.strictEqual(await CoinType.decodeAddress(BigInt(60), Str.toLowerCase(vitalik)), vitalik)
  })
})
