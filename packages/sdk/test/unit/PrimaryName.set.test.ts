import { assert, describe, it } from "@effect/vitest"
import { Ensforge, PrimaryName, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { http, labelhash } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { mainnet } from "viem/chains"

const signer = privateKeyToAccount("0x0123456789012345678901234567890123456789012345678901234567890123")
// No request reaches the transport: every case fails while the options are checked, before the first read. Without
// public RPCs the client reaches Ethereum only.
const layer = Ensforge.layer({
  chain: mainnet,
  transports: { [mainnet.id]: http("http://127.0.0.1:9") },
  publicRpc: false,
  account: signer
})
const claim = {
  registrar: "0x0000000000D8e504002cC26E3Ec46D81971C1664",
  address: signer.address,
  name: "nick.eth",
  chainIds: [10, 8453],
  expiry: 1_900_000_000
} as const

describe("PrimaryName.set", () => {
  it.effect.each(
    [
      ["a name that is not normalized", { name: "Nick.eth" }, "InputError", "InvalidName"],
      [
        "a name with an encoded label",
        { name: `${`[${labelhash("nick").slice(2)}]`}.eth` },
        "InputError",
        "InvalidName"
      ],
      ["an address that is not one", { name: "nick.eth", address: "0x1234" }, "InputError", "InvalidAddress"],
      ["a coin that is not an EVM chain", { name: "nick.eth", coin: "btc" }, "InputError", "InvalidCoinType"],
      [
        "`ensureForward` on an L2",
        { name: "nick.eth", coin: { chainId: 10 }, ensureForward: true },
        "InputError",
        "InvalidCoinType"
      ],
      [
        "a chain without an L2 reverse registrar",
        { name: "nick.eth", coin: { chainId: 777 } },
        "ConfigError",
        "UnsupportedOnDeployment"
      ],
      [
        "an L2 the client does not reach",
        { name: "nick.eth", coin: { chainId: 10 } },
        "ConfigError",
        "ChainNotConfigured"
      ],
      ["a claim relayed with no chain chosen", { claim, signature: "0x" }, "InputError", "InvalidCoinType"],
      [
        "a claim relayed on a chain it does not cover",
        { claim, signature: "0x", coin: { chainId: 42161 } },
        "InputError",
        "InvalidCoinType"
      ]
    ] as const
  )("refuses %s before reading the chain", ([, options, tag, reason]) =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Write.prepare(PrimaryName.set(options)))

      assert.deepStrictEqual([error._tag, error.reason._tag], [tag, reason])
    }).pipe(Effect.provide(layer)))
})

describe("PrimaryName.signClaim", () => {
  it.effect.each(
    [
      ["no chains", { chainIds: [] }, "InputError", "InvalidCoinType"],
      ["chains out of order", { chainIds: [8453, 10] }, "InputError", "InvalidCoinType"],
      ["a repeated chain", { chainIds: [10, 10] }, "InputError", "InvalidCoinType"],
      ["the ENS chain", { chainIds: [1, 10] }, "InputError", "InvalidCoinType"],
      ["a testnet L2 through Ethereum mainnet", { chainIds: [10, 84532] }, "ConfigError", "UnsupportedOnDeployment"],
      ["a chain without an L2 reverse registrar", { chainIds: [777] }, "ConfigError", "UnsupportedOnDeployment"],
      ["an expiry past the registrars' hour", { chainIds: [10], expiresIn: 3601n }, "InputError", "InvalidDuration"],
      ["an expiry that is not ahead", { chainIds: [10], expiresIn: 0n }, "InputError", "InvalidDuration"],
      ["a name that is not normalized", { chainIds: [10], name: "Nick.eth" }, "InputError", "InvalidName"],
      ["an address that is not one", { chainIds: [10], address: "0x1234" }, "InputError", "InvalidAddress"]
    ] as const
  )("refuses %s before reading the chain", ([, options, tag, reason]) =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(PrimaryName.signClaim({ name: "nick.eth", ...options }))

      assert.deepStrictEqual([error._tag, error.reason._tag], [tag, reason])
    }).pipe(Effect.provide(layer)))
})
