import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import { type Account, type Address, type Chain, type Client, createClient, type Transport } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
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
 * The wallet that signs on `chainId`, on whatever chain it is: the configured wallet (or what its getter returns), or
 * a client for a local account. `undefined` when there is none. Writes switch it to the chain
 * (`internal/write/chainSwitch.ts`).
 *
 * @internal
 */
export const walletOn = (
  options: Ensforge.Ensforge.Options,
  { chainOf, transportOf }: Routes
) =>
(chainId: number): Effect.Effect<WalletClient | undefined, EnsforgeError.EnsforgeError> => {
  const { account, wallet } = options

  // A local account signs on any chain itself, through that chain's transport.
  if (isLocalAccount(account) && wallet === undefined) {
    const transport = transportOf(chainId)

    return Effect.succeed(
      transport === undefined ? undefined : createClient({ account, chain: chainOf(chainId), transport })
    )
  }
  if (typeof wallet !== "function") return Effect.succeed(wallet === undefined ? undefined : asClient(wallet))

  return Effect.tryPromise({
    // The function may answer without a Promise.
    try: () => Promise.resolve(wallet(chainId)),
    catch: (error) => fromViem(error, { chainId })
  }).pipe(Effect.map((current) => current === undefined ? undefined : asClient(current)))
}
