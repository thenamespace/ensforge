import { assert, describe, it } from "@effect/vitest"
import { Ensforge, PrimaryName } from "@ensforge/sdk"
import { primaryNameCoinType, reverseName } from "@ensforge/sdk/internal/reverse/coin"
import * as Effect from "effect/Effect"
import { http } from "viem"
import { mainnet } from "viem/chains"

// A transport that counts requests; nothing listens on the port, so a sent request would fail.
let requests = 0
const ens = Ensforge.make({
  chain: mainnet,
  transports: { [mainnet.id]: http("http://127.0.0.1:9", { onFetchRequest: () => void requests++ }) },
  publicRpc: false
})
const address = "0x225f137127d9067788314bc7fcc1f36746a3c3B5"

describe("PrimaryName", () => {
  // Reverse names are keyed by EVM addresses: other coins have no primary names, and the Universal Resolver finds no
  // resolver for them.
  it(
    "fails with InvalidCoinType for coins that are not EVM chains, before any request",
    { meta: { cases: ["P06", "P29", "K11"] } },
    async () => {
      requests = 0
      const coins = ["btc", 0n, 2n ** 32n, { chainId: 2 ** 31 }] as const

      const errors = await Promise.all(
        coins.map((coin) => PrimaryName.get(ens, { address, coin }).then(() => undefined, (error) => error))
      )

      assert.deepStrictEqual(
        errors.map((error) => [error?._tag, error?.reason._tag, error?.operation]),
        coins.map(() => ["InputError", "InvalidCoinType", "PrimaryName.get"])
      )
      assert.strictEqual(requests, 0)
    }
  )

  it(
    "reads no addresses without a request, and fails a list with one invalid input before any request",
    { meta: { cases: ["P17"] } },
    async () => {
      requests = 0

      const none = await PrimaryName.getMany(ens, { addresses: [] })
      const errors = await Promise.all([
        PrimaryName.getMany(ens, { addresses: [address, "0x1234"] }).then(() => undefined, (error) => error),
        PrimaryName.getMany(ens, { addresses: [address], coin: "btc" }).then(() => undefined, (error) => error)
      ])

      assert.deepStrictEqual(none, [])
      assert.deepStrictEqual(errors.map((error) => [error?._tag, error?.reason._tag, error?.operation]), [
        ["InputError", "InvalidAddress", "PrimaryName.getMany"],
        ["InputError", "InvalidCoinType", "PrimaryName.getMany"]
      ])
      assert.strictEqual(requests, 0)
    }
  )

  // ENSIP-19: the address in lowercase hex without `0x`, and the coin type in hex without leading zeros. Any other
  // spelling is another node.
  it.effect(
    "spells reverse names in lowercase hex, with the coin type without leading zeros",
    () =>
      Effect.gen(function*() {
        const label = "225f137127d9067788314bc7fcc1f36746a3c3b5"
        const coins = [undefined, "eth", { chainId: 1 }, "default", { chainId: 10 }, { chainId: 8453 }] as const

        const coinTypes = yield* Effect.forEach(coins, (coin) => primaryNameCoinType(coin, 1, {}))

        assert.deepStrictEqual(coinTypes.map((coinType) => reverseName(address, coinType)), [
          `${label}.addr.reverse`,
          `${label}.addr.reverse`,
          `${label}.addr.reverse`,
          `${label}.default.reverse`,
          `${label}.8000000a.reverse`,
          `${label}.80002105.reverse`
        ])
      }),
    { meta: { cases: ["H16", "H17"] } }
  )

  // The chain ENS runs on reads `addr.reverse`, on a testnet too; its L2s read their own namespace.
  it.effect(
    "reads Ethereum's reverse namespace for the ENS chain, and each L2 testnet's own",
    () =>
      Effect.gen(function*() {
        const sepolia = 11155111

        const [onSepolia, fromMainnet, baseSepolia] = yield* Effect.all([
          primaryNameCoinType({ chainId: sepolia }, sepolia, {}),
          primaryNameCoinType({ chainId: sepolia }, 1, {}),
          primaryNameCoinType({ chainId: 84532 }, sepolia, {})
        ])

        assert.deepStrictEqual([onSepolia, fromMainnet], [60n, 0x8000_0000n | BigInt(sepolia)])
        assert.strictEqual(
          reverseName(address, baseSepolia),
          "225f137127d9067788314bc7fcc1f36746a3c3b5.80014a34.reverse"
        )
      }),
    { meta: { cases: ["P28"] } }
  )
})
