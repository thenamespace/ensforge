import * as Effect from "effect/Effect"
import type { Account, Address } from "viem"
import { getChainId } from "viem/actions"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as WalletError from "../../WalletError.ts"
import { stateOf } from "../ensforge/ensforge.ts"
import { addressOf, type WalletClient } from "../ensforge/wallet.ts"
import { fromViem } from "../errors/fromViem.ts"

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
 * The wallet that signs on `chainId` and its account: the call's `account`, then the client's, then the wallet's.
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
  const wallet = yield* state.walletOn(chainId)
  if (wallet === undefined) {
    return yield* new WalletError.WalletError({ reason: new WalletError.WalletNotConfigured({}), ...context })
  }

  const signer = account ?? state.signer ?? wallet.account
  if (signer === undefined) {
    return yield* new WalletError.WalletError({ reason: new WalletError.AccountNotFound({}), ...context })
  }

  const actualChainId = wallet.chain?.id ?? (yield* Effect.tryPromise({
    try: () => getChainId(wallet),
    catch: (error) => fromViem(error, context)
  }))
  if (actualChainId !== chainId) {
    return yield* new WalletError.WalletError({
      reason: new WalletError.ChainMismatch({ expectedChainId: chainId, actualChainId }),
      ...context
    })
  }

  return { wallet, account: signer, address: addressOf(signer) }
})
