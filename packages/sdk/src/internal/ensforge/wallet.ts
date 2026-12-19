import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import { type Account, type Address, type Chain, type Client, createClient, custom, type Transport } from "viem"
import { getChainId, switchChain } from "viem/actions"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as WalletError from "../../WalletError.ts"
import { fromViem } from "../errors/fromViem.ts"
import type { Routes } from "./chains.ts"

/**
 * A viem client that can sign.
 *
 * @internal
 */
export type WalletClient = Client<Transport, Chain | undefined, Account | undefined>

/**
 * A viem client ensforge's options took, as the viem client it is.
 *
 * @internal
 */
// `ViemClientLike` drops viem's generic members only to keep app type checking cheap; every value is a viem client.
export const asClient = (client: Ensforge.ViemClientLike): WalletClient => client as WalletClient

/**
 * Whether `account` is a local account, which signs without a wallet.
 *
 * @internal
 */
export const isLocalAccount = (account: Account | Address | undefined): account is Account =>
  Predicate.isObject(account) && account.type === "local"

/**
 * The address of a signer option: an account's, or the address itself.
 *
 * @internal
 */
export function addressOf(account: Account | Address): Address
export function addressOf(account: Account | Address | undefined): Address | undefined
export function addressOf(account: Account | Address | undefined): Address | undefined {
  return Predicate.isObject(account) ? account.address : account
}

/**
 * The wallet that signs on `chainId`: switched to it, or built for a local account. `undefined` when there is none.
 *
 * @internal
 */
export const walletOn = (
  options: Ensforge.Ensforge.Options,
  { chainOf, transportOf }: Routes
) =>
(chainId: number): Effect.Effect<WalletClient | undefined, EnsforgeError.EnsforgeError> =>
  Effect.gen(function*() {
    const { account, wallet } = options
    const context = { chainId }

    // A local account signs on any chain itself, through that chain's transport.
    if (isLocalAccount(account) && wallet === undefined) {
      const transport = transportOf(chainId)

      return transport === undefined ? undefined : createClient({ account, chain: chainOf(chainId), transport })
    }

    const current = typeof wallet === "function"
      ? yield* Effect.tryPromise({ try: async () => wallet(chainId), catch: (error) => fromViem(error, context) })
      : wallet
    if (current === undefined) return undefined

    const connected = asClient(current)
    const onChain = connected.chain?.id ?? (yield* Effect.tryPromise({
      try: () => getChainId(connected),
      catch: (error) => fromViem(error, context)
    }))
    if (onChain === chainId || options.switchChain === false) return connected

    const switched = yield* Effect.tryPromise({
      try: () => switchChain(connected, { id: chainId }),
      catch: (error) => fromViem(error, context)
    }).pipe(
      Effect.as(true),
      // The user refusing the switch is their answer. Any other failure (a wallet that cannot switch) leaves the
      // wallet where it is, and the write reports the mismatch.
      Effect.catch((error) =>
        WalletError.isWalletError(error) && error.reason._tag === "UserRejected"
          ? Effect.fail(error)
          : Effect.succeed(false)
      )
    )
    if (!switched) return connected

    // The wallet's client keeps the chain it was made on; sign through it on the new chain.
    return createClient({
      account: connected.account,
      chain: chainOf(chainId),
      transport: custom({ request: connected.request })
    })
  })
