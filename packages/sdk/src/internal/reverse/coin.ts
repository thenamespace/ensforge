import * as Deployments from "@ensforge/contracts/Deployments"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import type { Address } from "viem"

import type * as CoinType from "../../CoinType.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as InputError from "../../InputError.ts"
import * as Coin from "../coinType/coinType.ts"

/**
 * Ethereum's coin type, whose primary names live under `addr.reverse`.
 *
 * @internal
 */
export const ethCoinType = BigInt(60)

/**
 * ENSIP-19's default EVM coin type, whose primary names live under `default.reverse`.
 *
 * @internal
 */
export const defaultCoinType = BigInt(0x8000_0000)

/**
 * The coin type of a primary name: an EVM chain, or `"default"` for every EVM chain (ENSIP-19). Non-EVM coins have no
 * address-keyed reverse name. The chain ENS runs on reads Ethereum's primary names (`addr.reverse`), on a testnet too.
 * Only a coin symbol loads the coin registry.
 *
 * @internal
 */
export const primaryNameCoinType = Effect.fnUntraced(function*(
  coin: CoinType.Input | "default" | undefined,
  ensChainId: number,
  context: EnsforgeError.Context
): Effect.fn.Return<bigint, InputError.InputError> {
  const coinType = coin === undefined
    ? ethCoinType
    : coin === "default"
    ? defaultCoinType
    : Predicate.isString(coin)
    ? yield* Effect.fromResult(
      (yield* Effect.promise(() => import("../coinType/registry.ts"))).fromInput(coin, context)
    )
    : Predicate.isObject(coin)
    ? yield* Effect.fromResult(Coin.fromChainId(coin.chainId, context))
    : coin
  if (!Coin.isEvm(coinType)) return yield* Effect.fromResult(Coin.invalidCoinType(coin, context))
  if (ensChainId !== 1 && coinType === Result.getOrUndefined(Coin.fromChainId(ensChainId))) return ethCoinType

  return coinType
})

/**
 * The ENSIP-19 reverse name of an address for an EVM coin type: the address in lowercase hex without `0x`, then
 * `addr`, `default` or the coin type in hex without leading zeros.
 *
 * @internal
 */
export const reverseName = (address: Address, coinType: bigint): string => {
  const label = Str.toLowerCase(Str.slice(2)(address))
  const namespace = coinType === ethCoinType ? "addr" : coinType === defaultCoinType ? "default" : coinType.toString(16)

  return `${label}.${namespace}.reverse`
}

/**
 * The `L2ReverseRegistrar` of `chainId` that a client on `ensChainId` reads, or `undefined` when there is none: mainnet
 * L2s through Ethereum mainnet, testnet L2s through Sepolia, and either through any other chain, such as a devnet.
 *
 * @internal
 */
export const l2RegistrarOf = (ensChainId: number, chainId: number): Address | undefined => {
  const registrars: Readonly<Record<number, Address | undefined>> = ensChainId === 1
    ? Deployments.mainnetL2ReverseRegistrars
    : ensChainId === 11155111
    ? Deployments.testnetL2ReverseRegistrars
    : Deployments.l2ReverseRegistrars

  return registrars[chainId]
}
