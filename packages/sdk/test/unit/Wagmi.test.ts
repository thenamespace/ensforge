import { assert, describe, it } from "@effect/vitest"
import * as Wagmi from "@ensforge/sdk/effect/Wagmi"
import { AccountChanges } from "@ensforge/sdk/internal/ensforge/accountChanges"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import { type Chain, http } from "viem"
import { base, mainnet, sepolia } from "viem/chains"
import { createConfig, mock } from "wagmi"
import { connect, disconnect } from "wagmi/actions"

const alice = "0x00000000000000000000000000000000000A11cE"

// Choosing the chain makes no request: the transports are never called.
const wagmiConfig = (chains: readonly [Chain, ...Array<Chain>]) =>
  createConfig({
    chains,
    transports: Object.fromEntries(chains.map((chain) => [chain.id, http("http://127.0.0.1:1")])),
    connectors: [mock({ accounts: [alice] })],
    storage: null
  })

describe("Wagmi.fromConfig", () => {
  it.effect.each(
    [
      ["mainnet when configured", [base, sepolia, mainnet], {}, mainnet.id],
      ["the first chain with a built-in deployment", [base, sepolia], {}, sepolia.id],
      ["the chain asked for", [mainnet, sepolia], { chainId: sepolia.id }, sepolia.id]
    ] as const
  )("reads ENS on %s", ([, chains, options, expected]) =>
    Effect.gen(function*() {
      const ens = yield* Wagmi.fromConfig(wagmiConfig(chains), options)

      assert.strictEqual(ens.chain.id, expected)
    }))

  it.effect("tells of the wallet's account changes, and of nothing else", () =>
    Effect.gen(function*() {
      const config = wagmiConfig([mainnet, sepolia])
      const ens = yield* Wagmi.fromConfig(config)
      const seen: Array<string | undefined> = []
      assert(Predicate.hasProperty(ens, AccountChanges) && Predicate.isFunction(ens[AccountChanges]))
      const stop = ens[AccountChanges](() => seen.push(ens.account)) as () => void
      const connector = config.connectors[0]!

      yield* Effect.promise(() => connect(config, { connector }))
      config.setState((state) => ({ ...state, chainId: sepolia.id }))
      yield* Effect.promise(() => disconnect(config, { connector }))
      stop()
      yield* Effect.promise(() => connect(config, { connector }))

      assert.deepStrictEqual(seen, [alice, undefined])
    }))

  it.effect.each(
    [
      ["no configured chain has a deployment", [base], {}],
      ["the chain asked for is not in the config", [mainnet], { chainId: sepolia.id }]
    ] as const
  )("fails with UnknownChain when %s", ([, chains, options]) =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Wagmi.fromConfig(wagmiConfig(chains), options))

      assert.strictEqual(error.reason._tag, "UnknownChain")
    }))
})
