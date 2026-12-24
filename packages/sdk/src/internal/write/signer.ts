import * as Effect from "effect/Effect"
import { type Account, type Address, createClient, custom } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as WalletError from "../../WalletError.ts"
import { stateOf } from "../ensforge/ensforge.ts"
import { addressOf, isLocalAccount, type WalletClient } from "../ensforge/wallet.ts"
import { onChain } from "./chainSwitch.ts"

/**
 * A wallet on the write's chain and the account it signs with.
 *
 * @internal
 */
export interface Signer {
  readonly wallet: WalletClient
  readonly account: Account | Address
  readonly address: Address
}

/**
 * The wallet that signs on `chainId`, switched to it, and its account: the call's `account`, then the client's, then
 * the wallet's. A call's local account signs without a wallet, through the chain's read client.
 *
 * @internal
 */
export const resolveSigner = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  chainId: number,
  account: Account | Address | undefined
): Effect.fn.Return<Signer, EnsforgeError.EnsforgeError> {
  const state = stateOf(ens)
  const context = { chainId }
  const configured = yield* state.walletOn(chainId)
  const reader = state.clientOf(chainId)
  const wallet = configured ??
    (isLocalAccount(account) && reader !== undefined
      ? createClient({ account, chain: reader.chain, transport: custom(reader, { retryCount: 0 }) })
      : undefined)
  if (wallet === undefined) {
    return yield* new WalletError.WalletError({ reason: new WalletError.WalletNotConfigured({}), ...context })
  }

  const signer = account ?? state.signer ?? wallet.account
  if (signer === undefined) {
    return yield* new WalletError.WalletError({ reason: new WalletError.AccountNotFound({}), ...context })
  }

  return { wallet: yield* onChain(ens, wallet, chainId), account: signer, address: addressOf(signer) }
})
