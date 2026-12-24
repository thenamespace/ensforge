import * as Effect from "effect/Effect"
import { createClient, custom } from "viem"
import { getChainId, switchChain } from "viem/actions"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as WalletError from "../../WalletError.ts"
import { stateOf } from "../ensforge/ensforge.ts"
import { isLocalAccount, type WalletClient } from "../ensforge/wallet.ts"
import { fromViem } from "../errors/fromViem.ts"

/**
 * `wallet` on `chainId`: as it is when it is there already, otherwise after asking it to switch
 * (`wallet_switchEthereumChain`). A wallet that refuses, cannot switch, or may not be asked (`switchChain: false`)
 * fails with `ChainMismatch`. The client returned always names `chainId` as its chain, which viem sends on.
 *
 * @internal
 */
export const onChain = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  wallet: WalletClient,
  chainId: number
): Effect.fn.Return<WalletClient, EnsforgeError.EnsforgeError> {
  const state = stateOf(ens)
  const context = { chainId }
  // A local account's client is made for its chain. A wallet's client keeps the chain it was made with while the
  // user switches in the wallet, so the wallet is asked.
  const actualChainId = isLocalAccount(wallet.account) && wallet.chain !== undefined
    ? wallet.chain.id
    : yield* Effect.tryPromise({ try: () => getChainId(wallet), catch: (error) => fromViem(error, context) })
  // The wallet's client keeps the chain it was made with, if any; sign through it on the chain the wallet is on. It
  // retries as it is configured to: retrying around it would prompt the wallet again.
  const onTarget = () =>
    createClient({
      account: wallet.account,
      chain: state.chainOf(chainId),
      transport: custom({ request: wallet.request }, { retryCount: 0 })
    })
  if (actualChainId === chainId) return wallet.chain?.id === chainId ? wallet : onTarget()

  const mismatch = (cause?: unknown) =>
    new WalletError.WalletError({
      reason: new WalletError.ChainMismatch({ expectedChainId: chainId, actualChainId, cause }),
      ...context
    })
  if (!state.switchChain) return yield* mismatch()

  yield* Effect.tryPromise({ try: () => switchChain(wallet, { id: chainId }), catch: mismatch })

  return onTarget()
})
