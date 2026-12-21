/**
 * @title Signing with a wallet that connects later
 *
 * Pass a viem wallet client to sign writes. In a browser the wallet connects
 * after the client is made, so pass a getter: ensforge calls it on every
 * write, with the chain the write is sent on.
 */
import { Ensforge } from "@ensforge/sdk"
import { type Account, type Chain, http, type Transport, type WalletClient } from "viem"
import { mainnet } from "viem/chains"

export const program = async () => {
  // The app sets `wallet` when the user connects, for example to
  // `createWalletClient({ chain: mainnet, transport: custom(window.ethereum) })`.
  const connection: { wallet?: WalletClient<Transport, Chain, Account> } = {}

  const ens = Ensforge.make({
    chain: mainnet,
    // Reads go through the transports.
    transports: { [mainnet.id]: http(process.env["MAINNET_RPC_URL"]) },
    // Called on each write. Until it returns a wallet, writes fail with
    // `WalletError` (`WalletNotConfigured`). A wallet on another chain is asked
    // to switch first, unless `switchChain: false`.
    wallet: () => connection.wallet
  })

  // The signer's address follows the wallet the getter returned last; it is
  // `undefined` before the first write.
  return { chain: ens.chain.id, account: ens.account ?? null, connected: connection.wallet !== undefined }
}
